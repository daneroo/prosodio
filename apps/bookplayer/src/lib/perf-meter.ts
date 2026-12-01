/**
 * Performance meter readings: pure, no DOM. A log collects raw timestamps
 * (all in the page's `performance.now()` milliseconds); `readWindow` turns a
 * window of it into readings; `formatSummary` and `formatRow` into text.
 *
 * - Frames: rAF timestamps. fps is frames over elapsed time. A dropped frame
 *   is a missed multiple of the device's normal frame interval, measured
 *   before a timed run starts (60 Hz, 120 Hz…), not of the run's own median,
 *   which would follow a slowdown. Long gaps count: a timed run during which
 *   the page was hidden is void instead (see the runtime).
 * - Highlight-to-frame: from just before the word highlight swap to the
 *   frame after it, in ms, as median and 95th percentile.
 * - Long-frame coverage: share of the window covered by Long Animation Frames
 *   (frames whose work took over 50 ms) where the browser reports them
 *   (Chromium), else unavailable (null). Work in shorter frames is not seen.
 */

/** An interval over this many normal frame intervals is a drop. */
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
  longFramesSupported: boolean;
}

export function newPerfLog(
  startedAt: number,
  longFramesSupported: boolean,
): PerfLog {
  return {
    startedAt,
    frames: [],
    highlights: [],
    longFrames: [],
    longFramesSupported,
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
    longFramesSupported: log.longFramesSupported,
  };
}

export interface Readings {
  /** Window length in ms. */
  spanMs: number;
  /** Frames per second over the window; null before two frames. */
  fps: number | null;
  /** The normal frame interval drops are judged against, in ms; null
   *  before two frames. */
  frameMs: number | null;
  /** Frames missed, judged against `frameMs`. */
  dropped: number;
  /** Word highlights measured in the window. */
  highlightCount: number;
  highlightMedianMs: number | null;
  highlightP95Ms: number | null;
  /** 0–100; null when the browser has no Long Animation Frames. */
  longFramePct: number | null;
  /** Word trail copies alive right now. */
  wordTrailCopies: number;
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

/** The median frame interval over `[from, to]`: the device's normal frame
 *  interval when the page is idle. Null before two frames. */
export function medianFrameMs(
  log: PerfLog,
  from: number,
  to: number,
): number | null {
  return quantile(ascending(intervalsIn(log, from, to)), 0.5);
}

function intervalsIn(log: PerfLog, from: number, to: number): Array<number> {
  const intervals: Array<number> = [];
  let previous: number | null = null;
  for (const frame of log.frames) {
    if (frame < from || frame > to) continue;
    if (previous !== null) intervals.push(frame - previous);
    previous = frame;
  }
  return intervals;
}

/** Readings over `[from, to]`. Only what falls inside the window counts.
 *  Drops are judged against `normalFrameMs` when given (measured before a
 *  timed run), else against the window's own median interval. */
export function readWindow(
  log: PerfLog,
  from: number,
  to: number,
  wordTrailCopies: number,
  normalFrameMs: number | null = null,
): Readings {
  const intervals = intervalsIn(log, from, to);
  const frameMs = normalFrameMs ?? quantile(ascending(intervals), 0.5);
  let dropped = 0;
  let intervalSum = 0;
  for (const interval of intervals) {
    intervalSum += interval;
    if (frameMs !== null && interval > frameMs * DROP_FACTOR) {
      dropped += Math.round(interval / frameMs) - 1;
    }
  }

  const latencies = ascending(
    log.highlights
      .filter((highlight) => highlight.at >= from && highlight.at <= to)
      .map((highlight) => highlight.ms),
  );

  let longFramePct: number | null = null;
  if (log.longFramesSupported) {
    let longMs = 0;
    for (const { start, end } of log.longFrames) {
      longMs += Math.max(0, Math.min(end, to) - Math.max(start, from));
    }
    longFramePct = to > from ? (longMs / (to - from)) * 100 : 0;
  }

  return {
    spanMs: to - from,
    fps: intervalSum > 0 ? (intervals.length / intervalSum) * 1000 : null,
    frameMs,
    dropped,
    highlightCount: latencies.length,
    highlightMedianMs: quantile(latencies, 0.5),
    highlightP95Ms: quantile(latencies, 0.95),
    longFramePct,
    wordTrailCopies,
  };
}

const fixed = (value: number | null, digits: number) =>
  value === null ? "–" : value.toFixed(digits);

/** A timed run's one-line summary, labels spelled out enough to read cold.
 *  A run during which the page was hidden is marked VOID. */
export function formatSummary(readings: Readings, voided = false): string {
  const longFrames =
    readings.longFramePct === null
      ? "n/a"
      : `${readings.longFramePct.toFixed(1)}%`;
  return [
    ...(voided ? ["VOID (page hidden during the run)"] : []),
    `perf ${(readings.spanMs / 1000).toFixed(0)}s`,
    `fps ${fixed(readings.fps, 1)} (normal frame ${fixed(readings.frameMs, 1)}ms)`,
    `dropped ${readings.dropped}`,
    `highlight-to-frame p50 ${fixed(readings.highlightMedianMs, 1)}ms p95 ${fixed(readings.highlightP95Ms, 1)}ms n=${readings.highlightCount}`,
    `long-frame coverage ${longFrames}`,
    `word trail copies ${readings.wordTrailCopies}`,
  ].join(" | ");
}

/** The readout's compact row: short labels, no prose. */
export function formatRow(label: string, readings: Readings): string {
  const longFrames =
    readings.longFramePct === null
      ? "n/a"
      : `${readings.longFramePct.toFixed(0)}%`;
  return [
    label,
    `${fixed(readings.fps, 0)}fps`,
    `drop ${readings.dropped}`,
    `h→f ${fixed(readings.highlightMedianMs, 0)}/${fixed(readings.highlightP95Ms, 0)}ms`,
    `long ${longFrames}`,
    `copies ${readings.wordTrailCopies}`,
  ].join("  ");
}
