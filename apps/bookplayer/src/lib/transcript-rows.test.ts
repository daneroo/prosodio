import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildVttSequence } from "@prosodio/align";
import { scanRoot } from "@prosodio/corpus";

import type { PreparedAlignment } from "./alignment-client.ts";
import { loadTranscript } from "./transcript.ts";
import type { BookplayerConfig } from "./config.ts";
import {
  anchorCueIndex,
  anchorRowIndex,
  buildAlignmentRows,
  buildCueSegments,
  buildCuesRows,
  cuesFromArtifact,
} from "./transcript-rows.ts";
import type { AlignmentArtifact } from "@prosodio/align/browser";

/**
 * Hand-built PreparedAlignment inputs: only the columns the row builder reads
 * (vtt cue starts/texts, vtt token char ranges + cueIndex, the per-cue token
 * ranges, the gap columns) are real; the rest are empty placeholders. The
 * artifact is partial, so it is cast once here.
 */
interface CueSpec {
  startSec: number;
  text: string;
  /** [charStart, charEnd) per token, in cue text order. Empty = no tokens. */
  tokens: Array<[number, number]>;
}

function fixture({
  cues,
  leadingGapEpubTokens = 0,
  gapEpubTokens = [],
}: {
  cues: Array<CueSpec>;
  leadingGapEpubTokens?: number;
  gapEpubTokens?: Array<number>;
}): PreparedAlignment {
  const charStart: Array<number> = [];
  const charEnd: Array<number> = [];
  const cueIndex: Array<number> = [];
  const cueTokenStart: Array<number> = [];
  const cueTokenCount: Array<number> = [];
  cues.forEach((cue, index) => {
    cueTokenStart.push(cue.tokens.length > 0 ? charStart.length : -1);
    cueTokenCount.push(cue.tokens.length);
    for (const [start, end] of cue.tokens) {
      charStart.push(start);
      charEnd.push(end);
      cueIndex.push(index);
    }
  });
  const tokenCount = charStart.length;
  const artifact = {
    source: { vttTiming: "word" },
    vtt: {
      cues: {
        startSec: cues.map((cue) => cue.startSec),
        endSec: cues.map((cue) => cue.startSec + 1),
        text: cues.map((cue) => cue.text),
      },
      tokens: { charStart, charEnd, cueIndex },
    },
    match: { spans: [], gaps: [] },
  } as unknown as AlignmentArtifact;

  return {
    artifact,
    tokenStart: new Array<number>(tokenCount).fill(0),
    tokenEnd: new Array<number>(tokenCount).fill(0),
    epubSeq: new Array<number>(tokenCount).fill(-1),
    matchedRatio: cues.map(() => 0),
    gapEpubTokens,
    leadingGapEpubTokens,
    cueTokenStart,
    cueTokenCount,
  };
}

/** Joins segment text back together: must equal the cue text exactly. */
function joined(prepared: PreparedAlignment, cueIndex: number): string {
  return buildCueSegments(prepared, cueIndex)
    .map((segment) => segment.text)
    .join("");
}

describe("buildAlignmentRows", () => {
  test("leading gap row comes first when the stream starts with skipped EPUB tokens", () => {
    const prepared = fixture({
      cues: [{ startSec: 1, text: "one", tokens: [[0, 3]] }],
      leadingGapEpubTokens: 2,
    });

    expect(buildAlignmentRows(prepared)).toEqual([
      { kind: "gap", key: "leading-gap", tokens: 2 },
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
    ]);
  });

  test("no leading gap row when leadingGapEpubTokens is zero", () => {
    const prepared = fixture({
      cues: [{ startSec: 1, text: "one", tokens: [[0, 3]] }],
    });

    expect(buildAlignmentRows(prepared)).toEqual([
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
    ]);
  });

  test("a gap row follows the cue whose gap has EPUB tokens", () => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "one", tokens: [[0, 3]] },
        { startSec: 4, text: "two", tokens: [[0, 3]] },
      ],
      gapEpubTokens: [3, 0],
    });

    expect(buildAlignmentRows(prepared)).toEqual([
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
      { kind: "gap", key: "gap-1-0", tokens: 3 },
      { kind: "cue", key: "cue-4-1", cueIndex: 1 },
    ]);
  });

  test("zero-token gaps are skipped, including a missing gap entry", () => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "one", tokens: [[0, 3]] },
        { startSec: 4, text: "two", tokens: [[0, 3]] },
        { startSec: 7, text: "three", tokens: [[0, 5]] },
      ],
      gapEpubTokens: [0, 0],
    });

    expect(buildAlignmentRows(prepared)).toEqual([
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
      { kind: "cue", key: "cue-4-1", cueIndex: 1 },
      { kind: "cue", key: "cue-7-2", cueIndex: 2 },
    ]);
  });

  test("a cue with no tokens still gets its row", () => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "♪", tokens: [] },
        { startSec: 4, text: "two", tokens: [[0, 3]] },
      ],
      gapEpubTokens: [2, 0],
    });

    expect(buildAlignmentRows(prepared)).toEqual([
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
      { kind: "gap", key: "gap-1-0", tokens: 2 },
      { kind: "cue", key: "cue-4-1", cueIndex: 1 },
    ]);
  });
});

describe("buildCueSegments", () => {
  test("a cue with no tokens is one plain segment with the whole text", () => {
    const prepared = fixture({
      cues: [{ startSec: 1, text: "♪ music ♪", tokens: [] }],
    });

    expect(buildCueSegments(prepared, 0)).toEqual([
      { key: "plain-0", text: "♪ music ♪", tokenSeq: null },
    ]);
  });

  test("segments keep the punctuation and whitespace between tokens", () => {
    // "Hello, world!" — tokens "Hello" [0,5) and "world" [7,12).
    const prepared = fixture({
      cues: [
        {
          startSec: 1,
          text: "Hello, world!",
          tokens: [
            [0, 5],
            [7, 12],
          ],
        },
      ],
    });

    expect(buildCueSegments(prepared, 0)).toEqual([
      { key: "tok-0", text: "Hello", tokenSeq: 0 },
      { key: "gap-1", text: ", ", tokenSeq: null },
      { key: "tok-1", text: "world", tokenSeq: 1 },
      { key: "trail", text: "!", tokenSeq: null },
    ]);
    expect(joined(prepared, 0)).toBe("Hello, world!");
  });

  test("trailing text after the last token becomes a trail segment", () => {
    const prepared = fixture({
      cues: [{ startSec: 1, text: "wait...", tokens: [[0, 4]] }],
    });

    expect(buildCueSegments(prepared, 0)).toEqual([
      { key: "tok-0", text: "wait", tokenSeq: 0 },
      { key: "trail", text: "...", tokenSeq: null },
    ]);
  });

  test("no trail segment when the last token ends the cue text", () => {
    const prepared = fixture({
      cues: [{ startSec: 1, text: "done", tokens: [[0, 4]] }],
    });

    expect(buildCueSegments(prepared, 0)).toEqual([
      { key: "tok-0", text: "done", tokenSeq: 0 },
    ]);
  });

  test("leading text before the first token is kept, and the cue text is preserved", () => {
    // "  «Oui» ok" — leading quote/space before "Oui" [3,6), "ok" [8,10).
    const text = "  «Oui» ok";
    const prepared = fixture({
      cues: [
        {
          startSec: 1,
          text,
          tokens: [
            [3, 6],
            [8, 10],
          ],
        },
      ],
    });

    expect(buildCueSegments(prepared, 0)).toEqual([
      { key: "gap-0", text: "  «", tokenSeq: null },
      { key: "tok-0", text: "Oui", tokenSeq: 0 },
      { key: "gap-1", text: "» ", tokenSeq: null },
      { key: "tok-1", text: "ok", tokenSeq: 1 },
    ]);
    expect(joined(prepared, 0)).toBe(text);
  });

  test("token seqs are flat across cues", () => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "a", tokens: [[0, 1]] },
        {
          startSec: 2,
          text: "b c",
          tokens: [
            [0, 1],
            [2, 3],
          ],
        },
      ],
    });

    expect(buildCueSegments(prepared, 1)).toEqual([
      { key: "tok-1", text: "b", tokenSeq: 1 },
      { key: "gap-2", text: " ", tokenSeq: null },
      { key: "tok-2", text: "c", tokenSeq: 2 },
    ]);
  });
});

/** Cue lines as the artifact's parallel columns. */
function columns(
  cues: ReadonlyArray<{ startSec: number; endSec: number; text: string }>,
) {
  return {
    startSec: cues.map((cue) => cue.startSec),
    endSec: cues.map((cue) => cue.endSec),
    text: cues.map((cue) => cue.text),
  };
}

describe("cues view rows", () => {
  const specs: Array<CueSpec> = [
    { startSec: 1, text: "one", tokens: [[0, 3]] },
    { startSec: 4, text: "♪", tokens: [] },
    { startSec: 7, text: "three", tokens: [[0, 5]] },
  ];

  test("one cue row per cue, with no gap rows", () => {
    const prepared = fixture({
      cues: specs,
      leadingGapEpubTokens: 2,
      gapEpubTokens: [3, 1, 0],
    });

    expect(buildCuesRows(cuesFromArtifact(prepared))).toEqual([
      { kind: "cue", key: "cue-1-0", cueIndex: 0 },
      { kind: "cue", key: "cue-4-1", cueIndex: 1 },
      { kind: "cue", key: "cue-7-2", cueIndex: 2 },
    ]);
  });

  describe("the artifact's cues and the transcript loader's cues", () => {
    const tempDirs: Array<string> = [];
    afterEach(() => {
      for (const dir of tempDirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    // Millisecond times, so the artifact's rounding to ms changes nothing.
    const VTT = `WEBVTT

00:00:01.000 --> 00:00:03.500
one two

00:00:04.000 --> 00:00:06.250
♪

00:00:07.000 --> 01:00:16.000
three
`;

    /** The loader path: the VTT on disk, read by the transcript loader. */
    function loaderCues(vtt: string) {
      const base = mkdtempSync(join(tmpdir(), "transcript-rows-"));
      tempDirs.push(base);
      const corporaDir = join(base, "audiobooks");
      const transcriptionsDir = join(base, "transcriptions");
      const bookDir = join(corporaDir, "Book");
      mkdirSync(bookDir, { recursive: true });
      mkdirSync(transcriptionsDir, { recursive: true });
      writeFileSync(join(bookDir, "Book.m4b"), "");
      writeFileSync(join(bookDir, "cover.jpg"), "");
      writeFileSync(join(transcriptionsDir, "Book.vtt"), vtt);
      const config: BookplayerConfig = {
        repoRoot: base,
        activeRoot: { name: "fixtures", corporaDir, transcriptionsDir },
        dataDir: join(base, "data"),
        cacheFile: join(base, "data", "cache", "index.json"),
        evidenceDir: join(base, "data", "evidence"),
        ffprobeConcurrency: 2,
        audiobookshelf: null,
      };
      const [book] = scanRoot(config.activeRoot).books;
      if (!book) throw new Error("expected one book");
      return loadTranscript(config, book);
    }

    test("the same VTT yields the same complete cues and rows", () => {
      // The artifact path: the cue table the alignment stores for this VTT.
      const prepared = {
        artifact: { vtt: { cues: columns(buildVttSequence(VTT).cues) } },
      } as unknown as PreparedAlignment;
      const fromArtifact = cuesFromArtifact(prepared);
      const fromLoader = loaderCues(VTT);

      expect(fromArtifact).toEqual([
        { startSec: 1, endSec: 3.5, text: "one two" },
        { startSec: 4, endSec: 6.25, text: "♪" },
        { startSec: 7, endSec: 3616, text: "three" },
      ]);
      expect(fromLoader).toEqual(fromArtifact);
      expect(buildCuesRows(fromLoader ?? [])).toEqual(
        buildCuesRows(fromArtifact),
      );
    });

    test("the cues rows are the alignment view's cue rows", () => {
      const prepared = fixture({ cues: specs, gapEpubTokens: [3, 0, 0] });

      expect(buildCuesRows(cuesFromArtifact(prepared))).toEqual(
        buildAlignmentRows(prepared).filter((row) => row.kind === "cue"),
      );
    });
  });

  test("cuesFromArtifact reads start, end and text from the columns", () => {
    expect(cuesFromArtifact(fixture({ cues: specs }))).toEqual([
      { startSec: 1, endSec: 2, text: "one" },
      { startSec: 4, endSec: 5, text: "♪" },
      { startSec: 7, endSec: 8, text: "three" },
    ]);
  });

  test("no cues, no rows", () => {
    expect(buildCuesRows([])).toEqual([]);
  });
});

describe("scroll anchor", () => {
  const cues = [{ startSec: 1 }, { startSec: 4 }, { startSec: 7 }];

  test("the active cue is the anchor", () => {
    expect(anchorCueIndex(cues, 1, 5)).toBe(1);
  });

  test("between cues, the last cue started is the anchor", () => {
    expect(anchorCueIndex(cues, -1, 5.5)).toBe(1);
    expect(anchorCueIndex(cues, -1, 99)).toBe(2);
  });

  test("no audio position, or before the first cue: no anchor", () => {
    expect(anchorCueIndex(cues, -1, null)).toBe(-1);
    expect(anchorCueIndex(cues, -1, 0.5)).toBe(-1);
  });

  test("the anchor row is the cue's row, past any gap rows", () => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "a", tokens: [[0, 1]] },
        { startSec: 2, text: "b", tokens: [[0, 1]] },
      ],
      leadingGapEpubTokens: 2,
      gapEpubTokens: [3, 0],
    });
    const rows = buildAlignmentRows(prepared);

    // rows: leading gap, cue 0, gap, cue 1
    expect(anchorRowIndex(rows, 0)).toBe(1);
    expect(anchorRowIndex(rows, 1)).toBe(3);
  });

  test("no cue, or a cue without a row: no anchor row", () => {
    const rows = buildCuesRows([{ startSec: 1 }]);

    expect(anchorRowIndex(rows, -1)).toBe(-1);
    expect(anchorRowIndex(rows, 5)).toBe(-1);
  });
});
