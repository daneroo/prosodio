import { alignTexts, readTexts, type AlignOptions } from "./align-book.ts";
import type { MatchingStep } from "./contracts.ts";
import {
  compareAlignments,
  countBook,
  type BookChange,
  type BookCounts,
} from "./evaluation.ts";
import type { BookFiles } from "./runner.ts";

/**
 * One of the runner's worker processes: gets a book and a job, answers with
 * the book's counts, and waits for the next one. No text leaves the process.
 */

export type BookJob =
  ({ kind: "count" } & AlignOptions) | ({ kind: "compare" } & CompareOptions);

/** What to compare: two lists of matching steps, run on the same words. */
export interface CompareOptions extends Omit<AlignOptions, "steps"> {
  before: readonly MatchingStep[];
  after: readonly MatchingStep[];
}

export interface WorkerRequest {
  book: BookFiles;
  job: BookJob;
}

export type WorkerAnswer =
  | { ok: true; result: BookCounts | BookChange; seconds: number }
  | { ok: false; error: string };

process.on("message", (request: WorkerRequest) => {
  void answer(request).then((reply) => process.send!(reply));
});
// The run is over or was stopped: nobody waits for an answer any more.
process.on("disconnect", () => process.exit());

async function answer({ book, job }: WorkerRequest): Promise<WorkerAnswer> {
  const started = performance.now();
  try {
    const result = await runJob(book, job);
    return { ok: true, result, seconds: (performance.now() - started) / 1000 };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function runJob(
  book: BookFiles,
  job: BookJob,
): Promise<BookCounts | BookChange> {
  const texts = await readTexts(
    await Bun.file(book.vttPath).text(),
    await Bun.file(book.epubPath).arrayBuffer(),
    job,
  );
  return job.kind === "count"
    ? countBook(alignTexts(texts, job.steps))
    : compareAlignments(
        alignTexts(texts, job.before),
        alignTexts(texts, job.after),
      );
}
