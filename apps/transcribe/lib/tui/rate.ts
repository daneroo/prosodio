/**
 * The transcription rate: how many times faster than real time a
 * transcription ran. Pure functions, no drawing (spec #95).
 */

import type { Transcript } from "./library.ts";

type Run = Pick<Transcript, "audioSec" | "elapsedSec">;

/** A book's rate: its audio over its transcription time; null when either
 * is unknown. */
export const bookRate = (t: Run): number | null =>
  t.audioSec !== null && t.elapsedSec !== null && t.elapsedSec > 0
    ? t.audioSec / t.elapsedSec
    : null;

/** The rate of several books: their total audio over their total time,
 * counting only books whose rate is known; null when none is. */
export function totalRate(ts: readonly Run[]): number | null {
  const known = ts.filter((t) => bookRate(t) !== null);
  const time = known.reduce((n, t) => n + t.elapsedSec!, 0);
  return time > 0 ? known.reduce((n, t) => n + t.audioSec!, 0) / time : null;
}

/** A rate as shown, rounded: `67×`; `?` when unknown. */
export const formatRate = (rate: number | null): string =>
  rate === null ? "?" : `${Math.round(rate)}×`;
