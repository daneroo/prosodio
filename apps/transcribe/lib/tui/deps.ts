import { createLibrary, type Library } from "./library.ts";

/** Run `fn` once after `ms` milliseconds; the returned function cancels it. */
export type After = (ms: number, fn: () => void) => () => void;

/**
 * The screen's outside world, as one object: tests and the real app differ
 * only here. Book transcription and the clock's `now` join it with the
 * transcription queue's run (spec #86).
 */
export interface TranscribeTuiDeps {
  library: Library;
  /** Timers, so tests can drive time (messages fade). */
  after: After;
}

export function createDeps(): TranscribeTuiDeps {
  return {
    library: createLibrary(),
    after: (ms, fn) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };
}
