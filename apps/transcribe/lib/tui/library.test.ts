import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../config.ts";
import { loadLibrary, measureStorage } from "./library.ts";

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
