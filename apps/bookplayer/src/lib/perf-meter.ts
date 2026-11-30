/**
 * Performance meter readings: pure, no DOM. A log collects raw timestamps
 * (all in the page's `performance.now()` milliseconds); `readWindow` turns a
 * window of it into readings; `formatReadings` into the readout's text.
 *
 * - Frames: rAF timestamps. A displayed rate is not assumed: the typical
 *   frame interval is the median observed one (16.7 ms at 60 Hz, 8.3 ms at
 *   120 Hz), and a dropped frame is a missed multiple of it.
 * - Highlight-to-frame: from the word highlight call to the frame after it is
 *   painted, in ms, as median and 95th percentile.
 * - Busy: share of the window covered by Long Animation Frames (frames whose
 *   work took over 50 ms) where the browser reports them (Chromium), else
 *   unavailable (null). A lower bound on main-thread load, not a profile.
 */

/** A gap this long between frames is a paused page (hidden tab), not a drop:
 *  it counts toward neither fps nor dropped frames. */
export const PAUSE_MS = 1000;

/** An interval over this many typical intervals is a drop. */
const DROP_FACTOR = 1.5;

export interface PerfLog {
  /** When this log began (last reset). */
  startedAt: number;
  /** rAF timestamps, ascending. */
  frames: Array<number>;
  /** One per word highlight: its call time and its time to the next painted
   *  frame. */
  highlights: Array<{ at: number; ms: number }>;
  /** Long Animation Frames, ascending by start. */
  longFrames: Array<{ start: number; end: number }>;
  /** Whether the browser reports Long Animation Frames at all. */
  busySupported: boolean;
}

export function newPerfLog(startedAt: number, busySupported: boolean): PerfLog {
  return {
    startedAt,
    frames: [],
    highlights: [],
    longFrames: [],
    busySupported,
  };
}

/** The log without anything before `before`: between timed runs the meter
 *  keeps only its rolling window, so the log (and the work of reading it)
 *  stays small however long the meter is on. */
export function trimLog(log: PerfLog, before: number): PerfLog {
  return {
    startedAt: Math.max(log.startedAt, before),
    frames: log.frames.filter((frame) => frame >= before),
    highlights: log.highlights.filter((highlight) => highlight.at >= before),
    longFrames: log.longFrames.filter((frame) => frame.end >= before),
    busySupported: log.busySupported,
  };
}

export interface Readings {
  /** Window length in ms. */
  spanMs: number;
  /** Frames per second over the observed intervals; null before two frames. */
  fps: number | null;
  /** The median frame interval in ms; null before two frames. */
  typicalMs: number | null;
  /** Frames missed, judged against the typical interval. */
  dropped: number;
  /** Word highlights measured in the window. */
  highlightCount: number;
  highlightMedianMs: number | null;
  highlightP95Ms: number | null;
  /** 0–100; null when the browser has no Long Animation Frames. */
  busyPct: number | null;
  /** Word trail copies alive right now. */
  trailCopies: number;
}

/** The value at quantile `q` (0–1) of ascending `sorted`, interpolated
 *  linearly between ranks; null when empty. */
export function quantile(
  sorted: ReadonlyArray<number>,
  q: number,
): number | null {
  if (sorted.length === 0) return null;
  const at = q * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (at - lo);
}

const ascending = (values: ReadonlyArray<number>) =>
  [...values].sort((a, b) => a - b);

/** Readings over `[from, to]`. Only what falls inside the window counts. */
export function readWindow(
  log: PerfLog,
  from: number,
  to: number,
  trailCopies: number,
): Readings {
  // Frame intervals whose both ends are in the window, pauses excluded.
  const intervals: Array<number> = [];
  let previous: number | null = null;
  for (const frame of log.frames) {
    if (frame < from || frame > to) continue;
    if (previous !== null && frame - previous < PAUSE_MS) {
      intervals.push(frame - previous);
    }
    previous = frame;
  }
  const typicalMs = quantile(ascending(intervals), 0.5);
  let dropped = 0;
  let intervalSum = 0;
  for (const interval of intervals) {
    intervalSum += interval;
    if (typicalMs !== null && interval > typicalMs * DROP_FACTOR) {
      dropped += Math.round(interval / typicalMs) - 1;
    }
  }

  const latencies = ascending(
    log.highlights
      .filter((highlight) => highlight.at >= from && highlight.at <= to)
      .map((highlight) => highlight.ms),
  );

  let busyPct: number | null = null;
  if (log.busySupported) {
    let busyMs = 0;
    for (const { start, end } of log.longFrames) {
      busyMs += Math.max(0, Math.min(end, to) - Math.max(start, from));
    }
    busyPct = to > from ? (busyMs / (to - from)) * 100 : 0;
  }

  return {
    spanMs: to - from,
    fps: intervalSum > 0 ? (intervals.length / intervalSum) * 1000 : null,
    typicalMs,
    dropped,
    highlightCount: latencies.length,
    highlightMedianMs: quantile(latencies, 0.5),
    highlightP95Ms: quantile(latencies, 0.95),
    busyPct,
    trailCopies,
  };
}

const fixed = (value: number | null, digits: number) =>
  value === null ? "–" : value.toFixed(digits);

/** The cumulative one-liner Daniel posts: labels spelled out enough to read
 *  cold, one line so it pastes anywhere. */
export function formatSummary(readings: Readings): string {
  const busy =
    readings.busyPct === null ? "n/a" : `${readings.busyPct.toFixed(1)}%`;
  return [
    `perf ${(readings.spanMs / 1000).toFixed(0)}s`,
    `fps ${fixed(readings.fps, 1)} (frame ${fixed(readings.typicalMs, 1)}ms)`,
    `dropped ${readings.dropped}`,
    `highlight-to-frame p50 ${fixed(readings.highlightMedianMs, 1)}ms p95 ${fixed(readings.highlightP95Ms, 1)}ms n=${readings.highlightCount}`,
    `busy ${busy}`,
    `trail ${readings.trailCopies}`,
  ].join(" | ");
}

/** The readout's compact row: short labels, no prose. */
export function formatRow(label: string, readings: Readings): string {
  const busy =
    readings.busyPct === null ? "n/a" : `${readings.busyPct.toFixed(0)}%`;
  return [
    label,
    `${fixed(readings.fps, 0)}fps`,
    `drop ${readings.dropped}`,
    `h→f ${fixed(readings.highlightMedianMs, 0)}/${fixed(readings.highlightP95Ms, 0)}ms`,
    `busy ${busy}`,
    `trail ${readings.trailCopies}`,
  ].join("  ");
}
