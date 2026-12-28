import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { alignBook } from "./align-book.ts";
import { bookChance } from "./chance.ts";
import { config } from "./config.ts";
import { compareAlignments, countBook, matchedWords } from "./evaluation.ts";
import { aliceEpubBytes, fixturePaths } from "./fixture-paths.ts";
import { runResultsSchema } from "./run-results.ts";
import {
  compareBooks,
  countBooks,
  drawMatches,
  measureChance,
  readResults,
  resultsPath,
  runAllBooks,
  workerFile,
  type BookFiles,
} from "./runner.ts";

const alice: BookFiles = {
  id: "alice",
  base: "Alice",
  vttPath: fixturePaths.aliceVtt,
  epubPath: fixturePaths.aliceEpub,
};
/** A whole book, but a short one. */
const rabbit: BookFiles = {
  id: "rabbit",
  base: "Rabbit",
  vttPath: fixturePaths.rabbitVtt,
  epubPath: fixturePaths.rabbitEpub,
};
/** The same EPUB with a transcript of a few lines, so runs stay short. */
const dir = mkdtempSync(join(tmpdir(), "align-runner-"));
const shortVtt = join(dir, "short.vtt");
writeFileSync(
  shortVtt,
  "WEBVTT\n\n00:00:00.000 --> 00:00:30.000\nAlice was beginning to get very tired of sitting by her sister\n",
);
const short: BookFiles = {
  ...alice,
  id: "short",
  base: "Short",
  vttPath: shortVtt,
};
const missing: BookFiles = {
  ...short,
  base: "Missing",
  vttPath: join(dir, "nowhere.vtt"),
};
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const rabbitAligned = await alignBook(
  await Bun.file(rabbit.vttPath).text(),
  await Bun.file(rabbit.epubPath).arrayBuffer(),
);
const vttText = await Bun.file(alice.vttPath).text();
const epubBytes = await aliceEpubBytes();

describe("countBooks", () => {
  test("the processes give the counts this process gets, in the books' order", async () => {
    const finished: string[] = [];
    // Alice takes longer, so with two workers it finishes last.
    const [first, second] = await countBooks(
      [alice, short],
      {},
      { workers: 2, onBook: ({ book }) => finished.push(book.id) },
    );
    expect(first).toEqual(countBook(await alignBook(vttText, epubBytes)));
    expect(second!.words).toBe(12);
    expect(finished.sort()).toEqual(["alice", "short"]);
  }, 20_000);

  test("a book that fails doesn't stop the others, and is named", async () => {
    const finished: string[] = [];
    const run = countBooks(
      [missing, short],
      {},
      { workers: 1, onBook: ({ book }) => finished.push(book.base) },
    );
    await expect(run).rejects.toThrow(/1 of 2 books failed:\n {2}Missing: /);
    expect(finished).toEqual(["Short"]);
  }, 20_000);
});

test("an error in the caller's progress callback stops the run", async () => {
  let finished = 0;
  const run = countBooks(
    Array<BookFiles>(12).fill(short),
    {},
    {
      workers: 2,
      onBook: () => {
        finished += 1;
        throw new Error("no more");
      },
    },
  );
  await expect(run).rejects.toThrow("no more");
  await Bun.sleep(1500);
  // At most the book the other process was busy with.
  expect(finished).toBeLessThanOrEqual(2);
}, 20_000);

describe("compareBooks", () => {
  test("aligns the same files with both lists", async () => {
    const before = config.steps;
    const after = config.steps.slice(0, 1);
    const [change] = await compareBooks([alice], { before, after });
    expect(change).toEqual(
      compareAlignments(
        await alignBook(vttText, epubBytes),
        await alignBook(vttText, epubBytes, { steps: after }),
      ),
    );
    expect(change!.pairsLost).toBe(
      matchedWords(change!.before) - matchedWords(change!.after),
    );
    expect(change!.pairsLost).toBeGreaterThan(0);
  }, 20_000);
});

describe("measureChance", () => {
  test("measures the later steps on the book, step 1 with another book's EPUB", async () => {
    const other = { ...rabbit, id: "other" };
    const [first, second] = await measureChance([rabbit, other]);
    const own = rabbitAligned;
    const words = {
      vttNorms: own.vtt.words.map((word) => word.norm),
      epubNorms: own.epub.tokens.map((token) => token.norm),
    };
    expect(first!.counts).toEqual(countBook(own));
    expect(first!.laterSteps).toEqual(
      bookChance(words, own.spans, config.steps),
    );
    // Here the other book is the same one, so its text matches just as well.
    const { wordsGained } = first!.counts.steps[0]!;
    expect(wordsGained).toBeGreaterThan(0);
    expect(first!.wrongBookWords).toBe(wordsGained);
    expect(second!.wrongBookWords).toBe(wordsGained);
  }, 20_000);

  test("a book alone has no other book's text to try", async () => {
    const [only] = await measureChance([rabbit]);
    expect(only!.wrongBookWords).toBeUndefined();
  }, 20_000);
});

describe("drawMatches", () => {
  const books = ["a", "b", "c", "d"].map((id) => ({ ...rabbit, id }));
  const settings = { step: 1, seed: 3, count: 10 };

  test("the same seed gives the same draw, with one worker or several", async () => {
    const [one, several, reversed] = await Promise.all([
      drawMatches("fixtures", books, settings, { workers: 1 }),
      drawMatches("fixtures", books, settings, { workers: 3 }),
      drawMatches("fixtures", books.toReversed(), settings),
    ]);
    expect(one.matches).toHaveLength(10);
    expect(new Set(one.matches.map((m) => m.bookId)).size).toBeGreaterThan(1);
    expect({ ...several, date: one.date }).toEqual(one);
    expect(reversed.matches).toEqual(one.matches);
  }, 20_000);

  test("says what it was drawn from; books that aren't English take no part", async () => {
    const draw = await drawMatches("fixtures", [rabbit, short], settings);
    expect(draw).toMatchObject({
      root: "fixtures",
      step: 1,
      seed: 3,
      books: 1,
    });
    expect(draw.spans).toBe(rabbitAligned.steps[0]!.spans);
  }, 20_000);

  test("refuses a step that doesn't exist", async () => {
    const step = config.steps.length + 1;
    await expect(
      drawMatches("fixtures", books, { ...settings, step }),
    ).rejects.toThrow(`no step ${step}`);
  });
});

/** A scan that could read every folder. */
const allOf = (...books: BookFiles[]) => ({ books, unreadableFolders: 0 });

describe("runAllBooks", () => {
  const path = resultsPath(dir, "fixtures");
  beforeEach(() => rmSync(dirname(path), { recursive: true, force: true }));

  test("writes the results file, stamped with root, date and steps", async () => {
    const started = Date.now();
    const results = await runAllBooks("fixtures", allOf(short), path);
    const written = runResultsSchema.parse(
      JSON.parse(readFileSync(path, "utf8")),
    );
    expect(written).toEqual(results);
    expect(written.root).toBe("fixtures");
    expect(written.steps).toEqual([...config.steps]);
    expect(Date.parse(written.date)).toBeGreaterThanOrEqual(started);
    expect(written.books).toMatchObject([
      { id: "short", base: "Short", words: 12, english: false },
    ]);
    // Nothing else is left beside it.
    expect(readdirSync(dirname(path))).toEqual(["fixtures.results.json"]);
  }, 20_000);

  test("the last results can be read back; there are none before a run", async () => {
    expect(readResults(path)).toBeUndefined();
    const results = await runAllBooks("fixtures", allOf(short), path);
    expect(readResults(path)).toEqual(results);
    writeFileSync(path, JSON.stringify({ ...results, version: 0 }));
    expect(() => readResults(path)).toThrow();
  }, 20_000);

  test("runs the worker file it is given, wherever this module is", async () => {
    const repoRoot = join(import.meta.dir, "..", "..", "..");
    const run = (file: string) =>
      runAllBooks("fixtures", allOf(short), path, { workerFile: file });
    await expect(run(join(dir, "no-worker.ts"))).rejects.toThrow("Short");
    expect(existsSync(path)).toBe(false);
    expect((await run(workerFile(repoRoot))).books).toHaveLength(1);
  }, 20_000);

  test("a failed run leaves the last results as they were", async () => {
    await runAllBooks("fixtures", allOf(short), path);
    const last = readFileSync(path, "utf8");
    await expect(
      runAllBooks("fixtures", allOf(short, missing), path),
    ).rejects.toThrow("Missing");
    expect(readFileSync(path, "utf8")).toBe(last);
    expect(readdirSync(dirname(path))).toEqual(["fixtures.results.json"]);
  }, 20_000);

  test("a scan that missed a folder starts no run, and says why", async () => {
    await runAllBooks("fixtures", allOf(short), path);
    const last = readFileSync(path, "utf8");
    const aligned: string[] = [];
    await expect(
      runAllBooks("fixtures", { books: [short], unreadableFolders: 1 }, path, {
        onBook: ({ book }) => aligned.push(book.base),
      }),
    ).rejects.toThrow("couldn't read 1 folder,");
    expect(aligned).toEqual([]);
    expect(readFileSync(path, "utf8")).toBe(last);
  }, 20_000);

  test("without books it fails instead of writing an empty file", async () => {
    await expect(runAllBooks("fixtures", allOf(), path)).rejects.toThrow(
      "no books",
    );
    expect(existsSync(path)).toBe(false);
  });

  test("a run stopped halfway leaves the last results as they were", async () => {
    await runAllBooks("fixtures", allOf(short), path);
    const last = readFileSync(path, "utf8");
    // A process of its own, killed when its first book is done.
    const script = `
      import { runAllBooks } from ${JSON.stringify(join(import.meta.dir, "runner.ts"))};
      const [short, path] = JSON.parse(process.argv[1]);
      await runAllBooks("fixtures", { books: Array(50).fill(short), unreadableFolders: 0 }, path, {
        workers: 2,
        onBook: ({ done }) => { if (done === 1) console.log("one done"); },
      });
      console.log("finished");`;
    const run = spawn(process.execPath, [
      "-e",
      script,
      JSON.stringify([short, path]),
    ]);
    let output = "";
    run.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes("one done")) run.kill("SIGKILL");
    });
    await once(run, "close");
    expect(output).toContain("one done");
    expect(output).not.toContain("finished");
    expect(readFileSync(path, "utf8")).toBe(last);
    expect(readdirSync(dirname(path))).toEqual(["fixtures.results.json"]);
  }, 20_000);
});
