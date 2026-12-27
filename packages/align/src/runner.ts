import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AlignOptions } from "./align-book.ts";
import { config } from "./config.ts";
import type { BookChange, BookCounts } from "./evaluation.ts";
import {
  RUN_RESULTS_VERSION,
  runResultsSchema,
  type RunResults,
} from "./run-results.ts";
import type {
  BookJob,
  CompareOptions,
  WorkerAnswer,
  WorkerRequest,
} from "./run-worker.ts";

/**
 * Aligns many books in a few worker processes, so that whoever asks (the CLI,
 * the lab's server) stays free. The numbers are the evaluation's
 * (evaluation.ts); this only starts processes and writes the results file.
 */

export type { CompareOptions } from "./run-worker.ts";

export interface BookFiles {
  /** The library's book id. */
  id: string;
  base: string;
  vttPath: string;
  epubPath: string;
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
  onBook?: (progress: Progress<Result>) => void;
}

const defaultWorkers = 4;

// FULL RUN

/** Where the last full run of a root is kept; private like the books. */
export function resultsPath(repoRoot: string, root: string): string {
  return join(repoRoot, "data", "align", `${root}.results.json`);
}

/**
 * Aligns every book of a root with the shipped steps, then replaces the
 * results file in one move. If a book fails or the run is stopped, the file
 * stays as it was.
 */
export async function runAllBooks(
  root: string,
  books: readonly BookFiles[],
  path: string,
  options: RunOptions<BookCounts> = {},
): Promise<RunResults> {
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

// WORKER PROCESSES

/** `Result` is what the worker answers for this kind of job. */
async function runOnBooks<Result extends BookCounts | BookChange>(
  books: readonly BookFiles[],
  job: BookJob,
  { workers = defaultWorkers, onBook }: RunOptions<Result>,
): Promise<Result[]> {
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
        if (!worker?.connected) worker = startWorker();
        const answer = await ask(worker, { book, job });
        done += 1;
        if (answer.ok) {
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

function startWorker(): ChildProcess {
  const path = fileURLToPath(new URL("./run-worker.ts", import.meta.url));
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
