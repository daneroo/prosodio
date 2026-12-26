/**
 * Playback times: how far into the audio chapter and the book the listener is,
 * and what is left of each, in listening time (audio seconds divided by the
 * rate rounded to 0.05). Pure, and the same for both player modes.
 */
import { roundRate } from "#/lib/listening-rate";

/** An audio chapter runs to the start of the next one, the last to the end of
 *  the audiobook. */
export interface AudioChapterStart {
  /** Audio seconds. */
  startSec: number;
}

/** Listening seconds; null where unknown. */
export interface Timeline {
  position: number | null;
  left: number | null;
  /** From 0 to 1. */
  progress: number | null;
}

export interface PlaybackTimes {
  /** null for a book without audio chapters: there is nothing to show. */
  chapter: Timeline | null;
  book: Timeline;
}

export interface PlaybackTimesInput {
  /** Audio seconds. */
  audioPosition: number | null;
  /** Audio seconds. */
  duration: number | null;
  rate: number;
  /** In order; null while not known. */
  audioChapters: ReadonlyArray<AudioChapterStart> | null;
}

const UNKNOWN: Timeline = { position: null, left: null, progress: null };

export function playbackTimes({
  audioPosition,
  duration,
  rate,
  audioChapters,
}: PlaybackTimesInput): PlaybackTimes {
  const end = duration !== null && duration > 0 ? duration : null;
  // Follow mode's offset can lead past either end of the book.
  const at =
    audioPosition === null
      ? null
      : Math.min(Math.max(audioPosition, 0), end ?? Infinity);
  const listeningRate = roundRate(rate);
  return {
    chapter: chapterTimeline(at, end, listeningRate, audioChapters),
    book: timeline(at, 0, end, listeningRate),
  };
}

function chapterTimeline(
  at: number | null,
  bookEnd: number | null,
  listeningRate: number,
  chapters: ReadonlyArray<AudioChapterStart> | null,
): Timeline | null {
  if (chapters === null) return UNKNOWN;
  // One chapter is the whole book over again.
  if (chapters.length < 2) return null;
  if (at === null) return UNKNOWN;
  // What precedes the first chapter mark counts as a chapter of its own.
  const index = chapters.filter(({ startSec }) => startSec <= at).length - 1;
  return timeline(
    at,
    chapters[index]?.startSec ?? 0,
    chapters[index + 1]?.startSec ?? bookEnd,
    listeningRate,
  );
}

function timeline(
  at: number | null,
  start: number,
  end: number | null,
  listeningRate: number,
): Timeline {
  if (at === null) return UNKNOWN;
  const position = (at - start) / listeningRate;
  if (end === null) return { ...UNKNOWN, position };
  return {
    position,
    left: (end - at) / listeningRate,
    progress: end > start ? (at - start) / (end - start) : 1,
  };
}
