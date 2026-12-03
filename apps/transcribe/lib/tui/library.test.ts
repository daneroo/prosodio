import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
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
