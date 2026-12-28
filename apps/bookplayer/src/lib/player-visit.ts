/**
 * A visit: the player opened at a given time (`/player/<bookId>?at=<seconds>`)
 * to look at one place. It starts there, paused, with the transcript panel
 * open in the alignment view and steps shown, and leaves the listener's own
 * place alone: the saved audio position is neither read nor written
 * (audio-position-store.ts), nor are the panel's stored choices, whatever is
 * toggled during it (transcript-panel-choices.ts).
 *
 * The saved ebook position does change, since the reader saves each page it
 * shows. Opened normally again, the link takes the ebook to the audio's place
 * once the audio is on a matched word.
 */

/** Link or navigate props that open `bookId` at `sec`. null where the player
 *  could open normally instead, at the saved audio position: the link's own time
 *  isn't before the end, or the audio's length isn't known yet. */
export function playerVisit(
  bookId: string,
  sec: number,
  audioSec: number | null,
) {
  const at = visitTimeFor(sec);
  if (audioSec === null || visitTimeWithin(at, audioSec) === undefined) {
    return null;
  }
  return { to: "/player/$bookId", params: { bookId }, search: { at } } as const;
}

/** A hair into that moment, in whole hundredths: the audio element can read
 *  back a time just below the one it was given, which would make the word
 *  before the active one. */
export function visitTimeFor(sec: number): number {
  return Math.ceil((sec + 0.01) * 100) / 100;
}

/** The address's `at`, which the router has already parsed as JSON; undefined
 *  for anything but a time from 0 up. */
export function parseVisitTime(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) && raw >= 0
    ? raw
    : undefined;
}

/** The time to visit; undefined opens the book normally: no valid time, or one
 *  past the end. While the library hasn't read the length yet, any time is
 *  taken. `at` is checked again here: the router's `useSearch` still has the
 *  address's own value where `validateSearch` left it out. */
export function visitTimeWithin(
  at: unknown,
  durationSec: number | null,
): number | undefined {
  const time = parseVisitTime(at);
  if (time === undefined) return undefined;
  return durationSec === null || time < durationSec ? time : undefined;
}
