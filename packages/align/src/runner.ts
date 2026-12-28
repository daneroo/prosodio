import { fork, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AlignOptions } from "./align-book.ts";
import {
  wrongBooks,
  type MeasuredBook,
  type MeasuredWithWrongBook,
} from "./chance.ts";
import { config } from "./config.ts";
import { alignDataFolder } from "./data-folder.ts";
import { DRAW_VERSION, type Draw } from "./draw.ts";
import type { BookChange, BookCounts } from "./evaluation.ts";
import {
  RUN_RESULTS_VERSION,
  runResultsSchema,
  type RunResults,
} from "./run-results.ts";
import type {
  BookJob,
  CompareOptions,
  JobResults,
  WorkerAnswer,
  WorkerRequest,
} from "./run-worker.ts";
import { mergeDraws, type BookDraw, type DrawSettings } from "./sample.ts";

/**
 * Works through many books in a few worker processes, so that whoever asks (the
 * CLI, the lab's server) stays free. The numbers come from the pure modules
 * (evaluation.ts, chance.ts, sample.ts); this starts the processes, puts their
 * answers together and writes the results file.
 */

export type { CompareOptions } from "./run-worker.ts";
export type { DrawSettings } from "./sample.ts";

export interface BookFiles {
  /** The library's book id. */
  id: string;
  base: string;
  vttPath: string;
  epubPath: string;
}

/** The books of a root, as one scan found them. */
export interface ScannedBooks {
  books: readonly BookFiles[];
  /** Folders the scan couldn't read: above 0, books may be missing. */
  unreadableFolders: number;
}

/** One book's result, in the order the books finish. */
export interface Progress<Result> {
  book: BookFiles;
  result: Result;
  /** Time the book took in its process. */
  seconds: number;
  done: number;
  total: number;
}

export interface RunOptions<Result> {
  /** Worker processes. */
  workers?: number;
  /** The worker's file, for callers that bundle this module (see workerFile). */
  workerFile?: string;
  onBook?: (progress: Progress<Result>) => void;
}

const defaultWorkers = 4;

/**
 * The file each worker process runs. In a bundle this module no longer sits
 * beside it, so a bundled caller says where the repo is.
 */
export function workerFile(repoRoot: string): string {
  return join(repoRoot, "packages", "align", "src", "run-worker.ts");
}

// FULL RUN

/** Where the last full run of a root is kept; private like the books. */
export function resultsPath(repoRoot: string, root: string): string {
  return join(alignDataFolder(repoRoot), `${root}.results.json`);
}

/** The last full run; undefined before the first. Throws on any other file. */
export function readResults(path: string): RunResults | undefined {
  if (!existsSync(path)) return undefined;
  return runResultsSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/**
 * Aligns every book of a root with the shipped steps, then replaces the
 * results file in one move. If a book fails, the run is stopped or the scan
 * missed a folder, the file stays as it was.
 */
export async function runAllBooks(
  root: string,
  { books, unreadableFolders }: ScannedBooks,
  path: string,
  options: RunOptions<BookCounts> = {},
): Promise<RunResults> {
  if (unreadableFolders > 0) {
    const folders = unreadableFolders === 1 ? "folder" : "folders";
    throw new Error(
      `the library scan couldn't read ${unreadableFolders} ${folders}, so books may be missing: ` +
        "no full run until a new scan reads them all; the last results stay as they were",
    );
  }
  if (books.length === 0) throw new Error(`no books to align in "${root}"`);
  const { steps } = config;
  const counts = await countBooks(books, { steps }, options);
  const results = runResultsSchema.parse({
    version: RUN_RESULTS_VERSION,
    root,
    date: new Date().toISOString(),
    steps,
    books: books.map(({ id, base }, i) => ({ id, base, ...counts[i]! })),
  });
  const unfinished = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(unfinished, JSON.stringify(results));
  renameSync(unfinished, path);
  return results;
}

// SOME BOOKS, NOTHING WRITTEN

/** Counts in the order of `books`. Rejects if any book fails. */
export function countBooks(
  books: readonly BookFiles[],
  align: AlignOptions = {},
  options: RunOptions<BookCounts> = {},
): Promise<BookCounts[]> {
  return runOnBooks(books, { kind: "count", ...align }, options);
}

/** Reads each book once and aligns it with both lists of steps. */
export function compareBooks(
  books: readonly BookFiles[],
  compare: CompareOptions,
  options: RunOptions<BookChange> = {},
): Promise<BookChange[]> {
  return runOnBooks(books, { kind: "compare", ...compare }, options);
}

/**
 * What each step matches by chance. Reads every book once with its own EPUB,
 * then once more with another book's, for step 1.
 */
export async function measureChance(
  books: readonly BookFiles[],
  align: AlignOptions = {},
  options: RunOptions<MeasuredBook | BookCounts> = {},
): Promise<MeasuredWithWrongBook[]> {
  const steps = align.steps ?? config.steps;
  const measured = await runOnBooks(
    books,
    { ...align, kind: "chance", steps },
    options,
  );
  const partners = wrongBooks(measured);
  const swapped = books.flatMap((book, i) => {
    const partner = partners[i];
    if (partner === undefined) return [];
    const { epubPath } = books[partner]!;
    return [{ i, files: { ...book, epubPath } }];
  });
  const wrong = await countBooks(
    swapped.map(({ files }) => files),
    { ...align, steps: steps.slice(0, 1) },
    options,
  );
  const result: MeasuredWithWrongBook[] = [...measured];
  for (const [at, { i }] of swapped.entries()) {
    const wrongBookWords = wrong[at]!.steps[0]!.wordsGained;
    result[i] = { ...result[i]!, wrongBookWords };
  }
  return result;
}

/** Matches of one shipped step, drawn across the English books. */
export async function drawMatches(
  root: string,
  books: readonly BookFiles[],
  settings: DrawSettings,
  options: RunOptions<BookDraw> = {},
): Promise<Draw> {
  const { steps } = config;
  const { step, seed } = settings;
  if (!steps[step - 1]) {
    throw new Error(
      `there is no step ${step}; the steps are 1 to ${steps.length}`,
    );
  }
  const parts = await runOnBooks(books, { kind: "draw", ...settings }, options);
  return {
    version: DRAW_VERSION,
    root,
    date: new Date().toISOString(),
    steps: [...steps],
    step,
    seed,
    books: parts.filter((part) => part.english).length,
    spans: parts.reduce((total, part) => total + part.spans, 0),
    matches: mergeDraws(parts, settings),
  };
}

// WORKER PROCESSES

async function runOnBooks<Kind extends BookJob["kind"]>(
  books: readonly BookFiles[],
  job: BookJob & { kind: Kind },
  options: RunOptions<JobResults[Kind]>,
): Promise<JobResults[Kind][]> {
  type Result = JobResults[Kind];
  const { workers = defaultWorkers, onBook } = options;
  const results = new Array<Result>(books.length);
  const failures: string[] = [];
  const queue = books.entries();
  let done = 0;
  let stopped = false;

  // Each loop owns one process and takes the next book when it is free.
  const workThroughQueue = async () => {
    let worker: ChildProcess | undefined;
    try {
      for (const [index, book] of queue) {
        if (stopped) break;
        if (!worker?.connected) worker = startWorker(options.workerFile);
        const answer = await ask(worker, { book, job });
        done += 1;
        if (answer.ok) {
          // The worker answers what this kind of job asks for.
          const result = answer.result as Result;
          results[index] = result;
          const { seconds } = answer;
          onBook?.({ book, result, seconds, done, total: books.length });
        } else {
          failures.push(`${book.base}: ${answer.error}`);
        }
      }
    } catch (error) {
      // Only the caller's `onBook` throws; the other loops stop too.
      stopped = true;
      throw error;
    } finally {
      worker?.kill();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(workers, books.length) }, workThroughQueue),
  );

  if (failures.length > 0) {
    throw new Error(
      `${failures.length} of ${books.length} books failed:\n  ${failures.join("\n  ")}`,
    );
  }
  return results;
}

function startWorker(
  path = fileURLToPath(new URL("./run-worker.ts", import.meta.url)),
): ChildProcess {
  // Without this process's own flags, which are for its own script.
  const worker = fork(path, { execArgv: [] });
  // `ask` reports it; without a listener it would take this process down.
  worker.on("error", () => {});
  return worker;
}

/** A process that can't start, or dies with the book, answers with a failure. */
function ask(
  worker: ChildProcess,
  request: WorkerRequest,
): Promise<WorkerAnswer> {
  return new Promise((resolve) => {
    const settle = (answer: WorkerAnswer) => {
      worker.off("message", settle);
      worker.off("exit", died);
      worker.off("error", broken);
      resolve(answer);
    };
    const died = (code: number | null, signal: string | null) =>
      settle({
        ok: false,
        error: `its process ended (${signal ?? `exit ${code}`})`,
      });
    const broken = ({ message }: Error) =>
      settle({ ok: false, error: `its process failed (${message})` });
    worker.on("message", settle);
    worker.on("error", broken);
    worker.on("exit", died);
    worker.send(request);
  });
}
