import { config } from "../config.ts";
import { createLibrary, type Library, privateRoot } from "./library.ts";
import {
  createTranscribeBook,
  type TranscribeBook,
} from "./transcribe-book.ts";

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
  // Resolved now, so a missing root fails before the screen opens.
  const root = privateRoot();
  return {
    library: createLibrary(root),
    transcribeBook: createTranscribeBook({
      repoRoot: config.repoRoot,
      env: process.env,
    }),
    now: () => Date.now(),
    after: (ms, fn) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}
