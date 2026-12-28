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
  LONG_GAP_WORDS,
  anchorCueIndex,
  anchorRowIndex,
  buildRows,
  cuesFromArtifact,
  rowParts,
} from "./transcript-rows.ts";
import type { AlignmentArtifact } from "@prosodio/align/browser";

/**
 * Hand-built PreparedAlignment inputs: only the columns the row builder reads
 * (vtt cue starts/texts, vtt token char ranges, the per-cue token
 * ranges, epubSeq, the gap columns) are real; the rest are empty placeholders. The
 * artifact is partial, so it is cast once here.
 */
interface CueSpec {
  startSec: number;
  text: string;
  /** [charStart, charEnd) per token, in cue text order. Empty = no tokens. */
  tokens: Array<[number, number]>;
  /** Which of the tokens matched no ebook word. */
  unmatched?: Array<number>;
  /** The step of each token; 1 when absent. */
  steps?: Array<number>;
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
  const epubSeq: Array<number> = [];
  const tokenStep: Array<number> = [];
  const cueTokenStart: Array<number> = [];
  const cueTokenCount: Array<number> = [];
  cues.forEach((cue, index) => {
    cueTokenStart.push(cue.tokens.length > 0 ? charStart.length : -1);
    cueTokenCount.push(cue.tokens.length);
    cue.tokens.forEach(([start, end], token) => {
      epubSeq.push(cue.unmatched?.includes(token) ? -1 : charStart.length);
      tokenStep.push(
        cue.unmatched?.includes(token) ? -1 : (cue.steps?.[token] ?? 1),
      );
      charStart.push(start);
      charEnd.push(end);
      cueIndex.push(index);
    });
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
    epubSeq,
    tokenStep,
    matchedRatio: cues.map(() => 0),
    gapEpubTokens,
    leadingGapEpubTokens,
    cueTokenStart,
    cueTokenCount,
  };
}

const rowsOf = (prepared: PreparedAlignment) =>
  buildRows(cuesFromArtifact(prepared), prepared);

/** The view as text, one line per row: `[x]` an unmatched part, `|` before a
 *  gap note, `-` a row without a cue. */
function lines(prepared: PreparedAlignment, view: "alignment" | "cues") {
  const cues = cuesFromArtifact(prepared);
  const alignment = view === "alignment" ? prepared : null;
  return buildRows(cues, alignment).map((row) => {
    const text = rowParts(row, cues, alignment)
      .map((part) =>
        part.mark === "unmatched"
          ? `[${part.text}]`
          : part.mark === "gap"
            ? `|${part.text}`
            : part.text,
      )
      .join("");
    return row.cueIndex === null ? `-${text}` : text;
  });
}

describe("gap notes in the alignment view", () => {
  const long = LONG_GAP_WORDS;
  test.each([
    ["no gap", 0, [0, 0], ["one", "two"]],
    ["a missing gap entry", 0, [], ["one", "two"]],
    ["one word", 0, [1, 0], ["one|~1 word~", "two"]],
    ["several words", 0, [2, 0], ["one|~2 words~", "two"]],
    ["after the last cue", 0, [0, 3], ["one", "two|~3 words~"]],
    [
      "just short of long",
      0,
      [long - 1, 0],
      [`one|~${long - 1} words~`, "two"],
    ],
    ["long", 0, [long, 0], ["one", `-|~${long} words~`, "two"]],
    ["leading, one word", 1, [0, 0], ["-|~1 word~", "one", "two"]],
    ["leading, long", long, [0, 0], [`-|~${long} words~`, "one", "two"]],
  ])("%s", (_name, leadingGapEpubTokens, gapEpubTokens, expected) => {
    const prepared = fixture({
      cues: [
        { startSec: 1, text: "one", tokens: [[0, 3]] },
        { startSec: 4, text: "two", tokens: [[0, 3]] },
      ],
      leadingGapEpubTokens,
      gapEpubTokens,
    });

    expect(lines(prepared, "alignment")).toEqual(expected);
    expect(lines(prepared, "cues")).toEqual(["one", "two"]);
  });
});

describe("a cue's words and marks", () => {
  const cues: Array<CueSpec> = [
    { startSec: 1, text: "♪ music ♪", tokens: [] },
    {
      startSec: 2,
      text: "Hello, world!",
      tokens: [
        [0, 5],
        [7, 12],
      ],
      unmatched: [1],
    },
    {
      startSec: 3,
      text: "  «Oui» ok",
      tokens: [
        [3, 6],
        [8, 10],
      ],
      unmatched: [0],
    },
  ];

  test("each view shows the cue's text as it is, marked only when aligned", () => {
    const prepared = fixture({ cues });

    expect(lines(prepared, "alignment")).toEqual([
      "[♪ music ♪]",
      "Hello, [world]!",
      "  «[Oui]» ok",
    ]);
    expect(lines(prepared, "cues")).toEqual(cues.map(({ text }) => text));
  });

  test("the words carry their place in the whole VTT; other parts have none", () => {
    const prepared = fixture({ cues, gapEpubTokens: [0, 0, 2] });
    const row = rowsOf(prepared)[2]!;

    expect(
      rowParts(row, cues, prepared).map(({ text, tokenSeq }) => [
        text,
        tokenSeq,
      ]),
    ).toEqual([
      ["  «", null],
      ["Oui", 2],
      ["» ", null],
      ["ok", 3],
      ["~2 words~", null],
    ]);
  });

  test("each matched word has its step, and so has the text inside a phrase", () => {
    const steps: Array<CueSpec> = [
      {
        startSec: 1,
        text: "«one, two x three four»",
        tokens: [
          [1, 4],
          [6, 9],
          [10, 11],
          [12, 17],
          [18, 22],
        ],
        steps: [2, 2, 0, 2, 4],
        unmatched: [2],
      },
    ];
    const prepared = fixture({ cues: steps, gapEpubTokens: [3] });
    const [row] = rowsOf(prepared);

    expect(
      rowParts(row!, steps, prepared).map(({ text, step }) => [text, step]),
    ).toEqual([
      ["«", null],
      ["one", 2],
      [", ", 2],
      ["two", 2],
      [" ", null],
      ["x", null],
      [" ", null],
      ["three", 2],
      [" ", null],
      ["four", 4],
      ["»", null],
      ["~3 words~", null],
    ]);
    // The cues view knows no steps.
    const [cue] = buildRows(steps, null);
    expect(rowParts(cue!, steps, null).map(({ step }) => step)).toEqual([null]);
  });

  test("keys are unique in a row", () => {
    const prepared = fixture({ cues, gapEpubTokens: [1, 1, 1] });
    for (const row of rowsOf(prepared)) {
      const keys = rowParts(row, cues, prepared).map(({ key }) => key);
      expect(new Set(keys).size).toBe(keys.length);
    }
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

describe("cues", () => {
  const specs: Array<CueSpec> = [
    { startSec: 1, text: "one", tokens: [[0, 3]] },
    { startSec: 4, text: "♪", tokens: [] },
    { startSec: 7, text: "three", tokens: [[0, 5]] },
  ];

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
        rememberedAlignments: 0,
        audiobookshelf: null,
      };
      const [book] = scanRoot(config.activeRoot).books;
      if (!book) throw new Error("expected one book");
      return loadTranscript(config, book);
    }

    test("the same VTT yields the same complete cues", () => {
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
    expect(buildRows([], null)).toEqual([]);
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
      gapEpubTokens: [LONG_GAP_WORDS, 0],
    });
    const rows = rowsOf(prepared);

    // rows: leading gap, cue 0, gap, cue 1
    expect(anchorRowIndex(rows, 0)).toBe(1);
    expect(anchorRowIndex(rows, 1)).toBe(3);
  });

  test("no cue, or a cue without a row: no anchor row", () => {
    const rows = buildRows([{ startSec: 1 }], null);

    expect(anchorRowIndex(rows, -1)).toBe(-1);
    expect(anchorRowIndex(rows, 5)).toBe(-1);
  });
});
