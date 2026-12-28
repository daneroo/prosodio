import type { WordRanges } from "./contracts.ts";

/**
 * Word-time interpolation for a VTT cue lacking word-level timestamps: spread
 * `count` words evenly across `[startSec, endSec)`. Pure and browser-safe so it can be shared verbatim between the node-side vtt-sequence
 * builder and the browser-side artifact derive helpers (T1.3) — one formula,
 * never restated.
 */
export function interpolateWordTimes(
  startSec: number,
  endSec: number,
  count: number,
): number[] {
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    times.push(startSec + ((endSec - startSec) * i) / count);
  }
  return times;
}

/** When each word starts, and when the last cue ends. */
export interface TimedTranscript {
  words: readonly { timeSec: number }[];
  cues: readonly { endSec: number }[];
}

/**
 * From the gap's first word to the first word after it, or to the end of the
 * last cue. A gap with only ebook words takes no time.
 */
export function gapSeconds(
  gap: WordRanges,
  { words, cues }: TimedTranscript,
): number {
  const end = cues.at(-1)?.endSec ?? 0;
  const timeAt = (word: number) => words[word]?.timeSec ?? end;
  return timeAt(gap.vttEnd) - timeAt(gap.vttStart);
}
