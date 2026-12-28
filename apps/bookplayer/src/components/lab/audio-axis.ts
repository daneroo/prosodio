/** The time axis of a histogram over one book's audio. */

const BAR_MINUTES = [5, 10, 15, 30, 60];
/** More bars than this get too narrow to click. */
const MOST_BARS = 150;

/** Five minutes a bar, more for a long book. */
export function secondsPerAudioBar(lengthSec: number): number {
  const minutes = BAR_MINUTES.find((m) => lengthSec / (m * 60) <= MOST_BARS);
  return (minutes ?? BAR_MINUTES.at(-1)!) * 60;
}

const HOUR_STEPS = [1, 2, 5, 10, 20, 50];
const MOST_LABELS = 12;
/** A label runs to the right of its bar, so at the very end it wouldn't fit. */
const LABELS_UP_TO = 0.96;

/** One label per bar: the hour that starts there, or nothing. */
export function hourLabels(bars: number, secondsPerBar: number): Array<string> {
  const barsPerHour = 3600 / secondsPerBar;
  const hours = bars / barsPerHour;
  const step =
    HOUR_STEPS.find((s) => hours / s <= MOST_LABELS) ?? HOUR_STEPS.at(-1)!;
  return Array.from({ length: bars }, (_, bar) =>
    bar % (barsPerHour * step) === 0 && bar < bars * LABELS_UP_TO
      ? `${bar / barsPerHour} h`
      : "",
  );
}
