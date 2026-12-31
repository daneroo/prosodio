import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { config } from "../config.ts";
import {
  cleanBookRun,
  cleanStorage,
  loadLibrary,
  measureStorage,
  readTranscript,
} from "./library.ts";

const tmp = mkdtempSync(join(tmpdir(), "transcribe-tui-library-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const corporaDir = join(config.fixturesDir, "audiobooks");

describe("loadLibrary", () => {
  test("books with a VTT are counted but not listed", () => {
    const { books, totals } = loadLibrary({
      name: "fixtures",
      corporaDir,
      transcriptionsDir: join(config.fixturesDir, "transcriptions"),
    });
    expect(books).toEqual([]);
    expect(totals).toEqual({ m4b: 4, epub: 4, vtt: 4 });
  });

  test("without VTTs every book is untranscribed, with its ebook and path", () => {
    const empty = join(tmp, "no-vtt");
    mkdirSync(empty);
    const { books, totals } = loadLibrary({
      name: "fixtures",
      corporaDir,
      transcriptionsDir: empty,
    });
    expect(totals).toEqual({ m4b: 4, epub: 4, vtt: 0 });
    expect(books.map((b) => b.name)).toContain(
      "Lewis Carroll - Alices Adventures in Wonderland",
    );
    const alice = books.find((b) => b.name.startsWith("Lewis Carroll"))!;
    expect(alice.path).toBe(
      join(
        corporaDir,
        "Lewis Carroll - Alices Adventures in Wonderland",
        "Lewis Carroll - Alices Adventures in Wonderland.m4b",
      ),
    );
    expect(alice.hasEbook).toBe(true);
    expect(alice.sizeBytes).toBeGreaterThan(0);
  });
});

const ALICE = "Lewis Carroll - Alices Adventures in Wonderland";
const PETER = "Beatrix Potter - Fixture Rabbits 01 - The Tale of Peter Rabbit";
const provenance = (fields: object) =>
  `NOTE Provenance\n${JSON.stringify({
    input: "x.m4b",
    model: "tiny.en",
    wordTimestamps: false,
    segments: 1,
    ...fields,
  })}\n`;
const CUE = "00:00:00.000 --> 00:00:02.000\nDown the rabbit hole.\n";
/** A file's modification time, for transcripts dated by the file. */
const FILE_DATE = Date.parse("2026-11-02T08:00:00Z");

/** A transcriptions folder of its own, holding these VTTs. */
function transcriptions(vtts: Record<string, string>) {
  const dir = mkdtempSync(join(tmp, "transcriptions-"));
  for (const [name, text] of Object.entries(vtts)) {
    const path = join(dir, `${name}.vtt`);
    writeFileSync(path, text);
    utimesSync(path, FILE_DATE / 1000, FILE_DATE / 1000);
  }
  return dir;
}

describe("loadLibrary: transcribed books", () => {
  test("each book with a VTT, with its ebook and its transcript's provenance; a VTT with no audiobook is left out", () => {
    const dir = transcriptions({
      [ALICE]: `WEBVTT\n\n${provenance({
        generated: "2026-12-03T02:07:14.949Z",
        elapsedMs: 91825,
        durationSec: 6157.154558,
      })}\n${provenance({ generated: "2026-01-01T00:00:00.000Z", elapsedMs: 1 })}\n${CUE}`,
      [PETER]: `WEBVTT\n\n${CUE}`,
      "Demo - No Such Audiobook": `WEBVTT\n\n${provenance({
        generated: "2026-12-01T00:00:00.000Z",
        elapsedMs: 1000,
        durationSec: 60,
      })}`,
    });
    const { books, transcribed, totals } = loadLibrary({
      name: "fixtures",
      corporaDir,
      transcriptionsDir: dir,
    });
    expect(totals).toEqual({ m4b: 4, epub: 4, vtt: 2 });
    expect(books).toHaveLength(2);
    expect(transcribed.map((b) => b.name).sort()).toEqual([PETER, ALICE]);
    const alice = transcribed.find((b) => b.name === ALICE)!;
    expect(alice.path).toBe(join(corporaDir, ALICE, `${ALICE}.m4b`));
    expect(alice.hasEbook).toBe(true);
    // the first provenance note is the whole book's
    expect(alice.transcript).toEqual({
      generatedMs: Date.parse("2026-12-03T02:07:14.949Z"),
      audioSec: 6157.154558,
      elapsedSec: 91.825,
    });
    // without provenance: unknown values, dated by the file
    expect(transcribed.find((b) => b.name === PETER)!.transcript).toEqual({
      generatedMs: FILE_DATE,
      audioSec: null,
      elapsedSec: null,
    });
  });
});

describe("readTranscript", () => {
  const read = (text: string) =>
    readTranscript(join(transcriptions({ book: text }), "book.vtt"));
  const UNKNOWN = { generatedMs: FILE_DATE, audioSec: null, elapsedSec: null };

  test.each([
    ["no provenance", `WEBVTT\n\n${CUE}`],
    [
      "a provenance note after a cue",
      `WEBVTT\n\n${CUE}\n${provenance({ generated: "2026-12-03T02:07:14.949Z", elapsedMs: 1000, durationSec: 60 })}`,
    ],
    ["unreadable JSON", 'WEBVTT\n\nNOTE Provenance\n{"generated":\n'],
    ["not a VTT", provenance({ generated: "2026-12-03T02:07:14.949Z" })],
    ["an empty file", ""],
  ])("%s: unknown values, dated by the file", (_, text) => {
    expect(read(text)).toEqual(UNKNOWN);
  });

  test("each value missing or invalid is unknown on its own; a bad date falls back to the file's", () => {
    expect(
      read(
        `WEBVTT\n\n${provenance({ generated: "soon", elapsedMs: 0, durationSec: 60 })}`,
      ),
    ).toEqual({ generatedMs: FILE_DATE, audioSec: 60, elapsedSec: null });
  });

  test("a long transcript: its provenance is at the start", () => {
    const long = `WEBVTT\n\n${provenance({ generated: "2026-12-03T02:07:14.949Z", elapsedMs: 2000, durationSec: 120 })}\n${CUE.repeat(100_000)}`;
    expect(read(long)).toEqual({
      generatedMs: Date.parse("2026-12-03T02:07:14.949Z"),
      audioSec: 120,
      elapsedSec: 2,
    });
  });

  test("a missing file: every value unknown", () => {
    expect(readTranscript(join(tmp, "missing.vtt"))).toEqual({
      generatedMs: null,
      audioSec: null,
      elapsedSec: null,
    });
  });
});

describe("measureStorage", () => {
  test("cache counts files at any depth; work counts run folders", () => {
    const cacheDir = join(tmp, "cache");
    const workDir = join(tmp, "work");
    mkdirSync(join(cacheDir, "wav"), { recursive: true });
    mkdirSync(join(cacheDir, "vtt"), { recursive: true });
    writeFileSync(join(cacheDir, "wav", "a.wav"), "x".repeat(100));
    writeFileSync(join(cacheDir, "vtt", "a.vtt"), "x".repeat(10));
    writeFileSync(join(cacheDir, "vtt", "b.vtt"), "x".repeat(5));
    mkdirSync(join(workDir, "run-1", "logs"), { recursive: true });
    mkdirSync(join(workDir, "run-2"), { recursive: true });
    writeFileSync(join(workDir, "run-1", "logs", "whisper.log"), "x".repeat(7));
    writeFileSync(join(workDir, "run-2", "seg.wav"), "x".repeat(3));

    expect(measureStorage({ cacheDir, workDir })).toEqual({
      cache: { count: 3, bytes: 115 },
      work: { count: 2, bytes: 10 },
    });
  });

  test("missing folders measure zero", () => {
    expect(
      measureStorage({
        cacheDir: join(tmp, "missing-cache"),
        workDir: join(tmp, "missing-work"),
      }),
    ).toEqual({ cache: { count: 0, bytes: 0 }, work: { count: 0, bytes: 0 } });
  });
});

/** A cache and work tree in a fresh temporary folder, with a file beside
 * them that cleaning must never touch. */
function storageTree() {
  const base = mkdtempSync(join(tmp, "storage-"));
  const cacheDir = join(base, "cache");
  const workDir = join(base, "work");
  const file = (path: string, size = 1) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "x".repeat(size));
    return path;
  };
  const tree = {
    base,
    cacheDir,
    workDir,
    matterWav: file(join(cacheDir, "wav", "matter.wav"), 100),
    otherWav: file(join(cacheDir, "wav", "other.wav"), 50),
    matterVtt: file(join(cacheDir, "vtt", "matter-mtiny-en-wt0.vtt"), 10),
    matterRun: join(workDir, "matter-2026-12-02T10-00-00Z"),
    otherRun: join(workDir, "other-2026-12-01T10-00-00Z"),
    beside: file(join(base, "beside.txt")),
  };
  file(join(tree.matterRun, "logs", "whisper.log"), 7);
  file(join(tree.otherRun, "logs", "whisper.log"), 3);
  return tree;
}

const matterRun = (t: ReturnType<typeof storageTree>) => ({
  workDir: t.matterRun,
  outputPath: join(t.base, "output", "matter.vtt"),
  wavCachePaths: [t.matterWav],
  transcript: { generatedMs: null, audioSec: null, elapsedSec: null },
});

describe("cleanStorage", () => {
  test("empties the cache and work folders, keeping them and what is beside", async () => {
    const t = storageTree();
    await cleanStorage(t);
    expect(readdirSync(t.cacheDir)).toEqual([]);
    expect(readdirSync(t.workDir)).toEqual([]);
    expect(existsSync(t.beside)).toBe(true);
    expect(measureStorage(t)).toEqual({
      cache: { count: 0, bytes: 0 },
      work: { count: 0, bytes: 0 },
    });
  });

  test("missing folders have nothing to clean", async () => {
    const t = storageTree();
    rmSync(t.cacheDir, { recursive: true });
    await cleanStorage(t);
    expect(readdirSync(t.workDir)).toEqual([]);
    expect(existsSync(t.cacheDir)).toBe(false);
  });

  test("refuses an empty, relative or root folder, deleting nothing", async () => {
    const t = storageTree();
    for (const bad of ["", "relative/cache", "/"]) {
      await expect(
        cleanStorage({ cacheDir: bad, workDir: t.workDir }),
      ).rejects.toThrow("refusing to clean");
      await expect(
        cleanStorage({ cacheDir: t.cacheDir, workDir: bad }),
      ).rejects.toThrow("refusing to clean");
    }
    expect(measureStorage(t)).toEqual({
      cache: { count: 3, bytes: 160 },
      work: { count: 2, bytes: 10 },
    });
  });
});

describe("cleanBookRun", () => {
  test("refuses a path that reaches outside through a symlinked folder", async () => {
    const t = storageTree();
    const outside = mkdtempSync(join(tmp, "outside-"));
    const kept = join(outside, "matter.wav");
    writeFileSync(kept, "x");
    symlinkSync(outside, join(t.cacheDir, "linked"));
    const run = {
      ...matterRun(t),
      wavCachePaths: [join(t.cacheDir, "linked", "matter.wav")],
    };
    await expect(cleanBookRun(run, t)).rejects.toThrow("refusing to clean");
    expect(existsSync(kept)).toBe(true);
    expect(existsSync(t.matterRun)).toBe(true);
  });

  test("deletes the run's work folder and its WAVs, nothing else", async () => {
    const t = storageTree();
    await cleanBookRun(matterRun(t), t);
    expect(existsSync(t.matterRun)).toBe(false);
    expect(existsSync(t.matterWav)).toBe(false);
    expect(readdirSync(t.workDir)).toEqual(["other-2026-12-01T10-00-00Z"]);
    expect(existsSync(t.otherWav)).toBe(true);
    expect(existsSync(t.matterVtt)).toBe(true);
    expect(existsSync(t.beside)).toBe(true);
  });

  test("a run already gone cleans without error", async () => {
    const t = storageTree();
    await cleanBookRun(matterRun(t), t);
    await cleanBookRun(matterRun(t), t);
    expect(existsSync(t.otherRun)).toBe(true);
  });

  test("refuses paths outside the work and cache folders, deleting nothing", async () => {
    const t = storageTree();
    const run = matterRun(t);
    const bad = [
      { ...run, workDir: t.workDir },
      { ...run, workDir: "" },
      { ...run, workDir: join(t.workDir, "..", "beside.txt") },
      { ...run, workDir: t.matterWav },
      { ...run, wavCachePaths: [t.matterWav, t.beside] },
      { ...run, wavCachePaths: [t.cacheDir] },
      { ...run, wavCachePaths: ["wav/matter.wav"] },
    ];
    for (const r of bad)
      await expect(cleanBookRun(r, t)).rejects.toThrow("refusing to clean");
    await expect(cleanBookRun(run, { ...t, workDir: "" })).rejects.toThrow(
      "refusing to clean",
    );
    expect(existsSync(t.matterRun)).toBe(true);
    expect(existsSync(t.matterWav)).toBe(true);
    expect(existsSync(t.beside)).toBe(true);
  });
});
