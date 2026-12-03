import { createLibrary, type Library } from "./library.ts";
import { type TranscribeBook, transcribeBook } from "./transcribe-book.ts";

/** Run `fn` once after `ms` milliseconds; the returned function cancels it. */
export type After = (ms: number, fn: () => void) => () => void;

/**
 * The screen's outside world, as one object: tests and the real app differ
 * only here (spec #86).
 */
export interface TranscribeTuiDeps {
  library: Library;
  /** Transcribes one book; rejects with its work path on failure. */
  transcribeBook: TranscribeBook;
  /** The clock, so tests can drive time (elapsed time, the estimate). */
  now: () => number;
  /** Timers, so tests can drive time (messages fade, elapsed time moves). */
  after: After;
}

export function createDeps(): TranscribeTuiDeps {
  return {
    library: createLibrary(),
    transcribeBook,
    now: () => Date.now(),
    after: (ms, fn) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}
