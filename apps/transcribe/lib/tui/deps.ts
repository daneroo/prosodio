import { createLibrary, type Library } from "./library.ts";

/**
 * The screen's outside world, as one object: tests and the real app differ
 * only here. Book transcription and the clock join it with the transcription
 * queue (spec #86).
 */
export interface TranscribeTuiDeps {
  library: Library;
}

export function createDeps(): TranscribeTuiDeps {
  return { library: createLibrary() };
}
