/**
 * Where a book's audio starts, and where its position is kept: the saved audio
 * position, or on a visit (player-visit.ts) nowhere. The audio transport has
 * no other way to the saved position.
 */
export interface AudioPositionStore {
  /** Where to start in audio of this length; null: where it already is. */
  startFor: (durationSec: number) => number | null;
  save: (sec: number) => void;
}

/** The listener's own place in the book, in localStorage. */
export function savedAudioPosition(bookId: string): AudioPositionStore {
  const key = `bookplayer:${bookId}:audio`;
  return {
    startFor: (durationSec) => {
      try {
        const saved = Number.parseFloat(localStorage.getItem(key) ?? "");
        return saved > 0 && saved < durationSec ? saved : null;
      } catch {
        return null; // resume is best-effort
      }
    },
    save: (sec) => {
      try {
        localStorage.setItem(key, String(sec));
      } catch {
        /* persistence is best-effort */
      }
    },
  };
}

/** A visit's: starts at `time`, keeps nothing. */
export function visitAudioPosition(time: number): AudioPositionStore {
  return { startFor: () => time, save: () => {} };
}
