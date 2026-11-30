/**
 * Trail persistence: how long a word highlight takes to fade away once its
 * word is no longer active, in milliseconds; 0 means no word trail. A reader
 * preference for all books, set with a stepper in the reader toolbar.
 */

export const DEFAULT_TRAIL_PERSISTENCE_MS = 1000;
export const MAX_TRAIL_PERSISTENCE_MS = 5000;

const STEP_MS = 100;

/** localStorage key. Global, not per-book: a reading preference belongs to
 *  the reader, not the book. */
export const TRAIL_PERSISTENCE_KEY = "bookplayer:reader-trail-persistence";

function clamp(ms: number): number {
  return Math.min(MAX_TRAIL_PERSISTENCE_MS, Math.max(0, ms));
}

/** One 100 ms step in `direction`, held to 0–5000 and to whole steps so
 *  repeated steps never drift. */
export function stepTrailPersistence(ms: number, direction: 1 | -1): number {
  return clamp(Math.round((ms + direction * STEP_MS) / STEP_MS) * STEP_MS);
}

/** A stored value, or the default when missing or unparseable. */
export function parseStoredTrailPersistence(raw: string | null): number {
  if (raw === null || raw.trim() === "") return DEFAULT_TRAIL_PERSISTENCE_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? clamp(parsed) : DEFAULT_TRAIL_PERSISTENCE_MS;
}
