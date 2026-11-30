/**
 * The browser side of the performance meter: feeds `perf-meter.ts` from
 * requestAnimationFrame and the Long Animation Frames observer. It exists
 * only while a meter is running, and a meter runs only when the URL has
 * `?perf=1`. Without it, nothing here measures anything and `markHighlight`
 * is a no-op.
 */
import {
  PAUSE_MS,
  formatSummary,
  newPerfLog,
  readWindow,
} from "#/lib/perf-meter";
import type { PerfLog, Readings } from "#/lib/perf-meter";

/** The live window: long enough to read, short enough to follow the feel. */
export const ROLLING_MS = 5000;

export function perfRequested(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("perf") === "1"
  );
}

let trailCopyCount: () => number = () => 0;

/** Where the word trail's copy count comes from; 0 until the word trail
 *  exists (#53 wires it). */
export function setTrailCopyCount(provider: () => number): void {
  trailCopyCount = provider;
}

/** The log of the running meter; null when none runs. */
let current: PerfLog | null = null;

/**
 * Stamp a word highlight call: measures to the frame after it is painted.
 * The first rAF callback runs just before the paint that draws the highlight,
 * the second at the start of the next frame, after that paint. No-op unless
 * a meter runs.
 */
export function markHighlight(): void {
  if (!current) return;
  const at = performance.now();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      // performance.now(), not the callback's frame timestamp: that is the
      // frame's start, which can precede `at` and read negative.
      const ms = performance.now() - at;
      // A hidden page holds its frames: that wait is a pause, not a latency.
      if (current && ms < PAUSE_MS) current.highlights.push({ at, ms });
    });
  });
}

export interface PerfMeterHandle {
  /** Rolling (last few seconds) and cumulative (since the last reset). */
  read: () => { rolling: Readings; cumulative: Readings };
  /** Logs (and best-effort copies) the cumulative summary, then starts a new
   *  cumulative window. Returns the summary. */
  reset: () => string;
  stop: () => void;
}

export function startPerfMeter(): PerfMeterHandle {
  const busySupported =
    typeof PerformanceObserver !== "undefined" &&
    "supportedEntryTypes" in PerformanceObserver &&
    PerformanceObserver.supportedEntryTypes.includes("long-animation-frame");
  const newLog = () => newPerfLog(performance.now(), busySupported);
  let log = newLog();
  current = log;

  let frameId = requestAnimationFrame(function tick(frameTime) {
    log.frames.push(frameTime);
    frameId = requestAnimationFrame(tick);
  });

  let observer: PerformanceObserver | null = null;
  if (busySupported) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        log.longFrames.push({
          start: entry.startTime,
          end: entry.startTime + entry.duration,
        });
      }
    });
    observer.observe({ type: "long-animation-frame" });
  }

  const readCumulative = (now: number) =>
    readWindow(log, log.startedAt, now, trailCopyCount());

  return {
    read: () => {
      const now = performance.now();
      return {
        rolling: readWindow(
          log,
          Math.max(log.startedAt, now - ROLLING_MS),
          now,
          trailCopyCount(),
        ),
        cumulative: readCumulative(now),
      };
    },
    reset: () => {
      const summary = formatSummary(readCumulative(performance.now()));
      console.log(summary);
      // Best-effort (needs a secure context): console.log is the floor.
      if ("clipboard" in navigator) {
        void navigator.clipboard.writeText(summary).catch(() => {});
      }
      log = newLog();
      current = log;
      return summary;
    },
    stop: () => {
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      if (current === log) current = null;
    },
  };
}
