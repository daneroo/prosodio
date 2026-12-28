import { alignTexts, readTexts, type AlignOptions } from "./align-book.ts";
import { bookChance, type MeasuredBook } from "./chance.ts";
import type { MatchingStep } from "./contracts.ts";
import {
  compareAlignments,
  countBook,
  type BookChange,
  type BookCounts,
} from "./evaluation.ts";
import type { BookFiles } from "./runner.ts";
import { drawFromBook, type BookDraw, type DrawSettings } from "./sample.ts";

/**
 * One of the runner's worker processes: gets a book and a job, answers with
 * the result, and waits for the next one. Only a draw's few matches bring any
 * of the book's text with them.
 */

export type BookJob =
  | ({ kind: "count" } & AlignOptions)
  | ({ kind: "compare" } & CompareOptions)
  | ({ kind: "chance" } & AlignOptions & Pick<Required<AlignOptions>, "steps">)
  | ({ kind: "draw" } & DrawSettings);

/** What each kind of job answers. */
export interface JobResults {
  count: BookCounts;
  compare: BookChange;
  chance: MeasuredBook;
  draw: BookDraw;
}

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
  | { ok: true; result: JobResults[BookJob["kind"]]; seconds: number }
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
): Promise<JobResults[BookJob["kind"]]> {
  const texts = await readTexts(
    await Bun.file(book.vttPath).text(),
    await Bun.file(book.epubPath).arrayBuffer(),
    job.kind === "draw" ? {} : job,
  );
  switch (job.kind) {
    case "count":
      return countBook(alignTexts(texts, job.steps));
    case "compare":
      return compareAlignments(
        alignTexts(texts, job.before),
        alignTexts(texts, job.after),
      );
    case "chance": {
      const alignment = alignTexts(texts, job.steps);
      const words = {
        vttNorms: texts.vtt.words.map((word) => word.norm),
        epubNorms: texts.epub.tokens.map((token) => token.norm),
      };
      return {
        counts: countBook(alignment),
        laterSteps: bookChance(words, alignment.spans, job.steps),
      };
    }
    case "draw":
      return drawFromBook(book, alignTexts(texts), job);
  }
}
