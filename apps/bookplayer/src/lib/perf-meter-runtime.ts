/**
 * The browser side of the performance meter: feeds `perf-meter.ts` from
 * requestAnimationFrame and the Long Animation Frames observer. It exists
 * only while the meter is on (its switch in the settings panel). While off,
 * nothing here measures anything and `markHighlight` is a no-op.
 *
 * Between timed runs the log keeps only the rolling window. During a timed
 * run nothing is read or sorted: frames, highlights and long frames are only
 * appended, and the run is summarised once, at its end.
 */

import {
  formatSummary,
  medianFrameMs,
  newPerfLog,
  readWindow,
  trimLog,
} from "#/lib/perf-meter";
import type { PerfLog, Readings } from "#/lib/perf-meter";
import { createStore } from "#/lib/store";

/** Whether the meter is on. Never stored: off on every load, so it never runs
 *  by accident. */
export const perfMeterOn = createStore(false);

/** The live window: long enough to read, short enough to follow the feel. */
export const ROLLING_MS = 5000;

let wordTrailCopyCount: () => number = () => 0;

/** Where the count of live word trail copies comes from: the mounted reader;
 *  0 when there is none. */
export function setWordTrailCopyCount(provider: () => number): void {
  wordTrailCopyCount = provider;
}

/** The log of the running meter; null when none runs. */
let current: PerfLog | null = null;

/**
 * Stamp a word highlight swap, just before the old word highlight comes off:
 * measures to the frame after the new one is painted. The first rAF callback
 * runs just before the paint that draws it, the second at the start of the
 * next frame. The sample lands in the log it was stamped in, never in a later
 * run's. No-op unless a meter runs.
 */
export function markHighlight(): void {
  const log = current;
  if (!log) return;
  const at = performance.now();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (current === log) {
        log.highlights.push({ at, ms: performance.now() - at });
      }
    });
  });
}

export interface PerfMeterHandle {
  /** The last few seconds. Between runs only; a run reads nothing. */
  read: () => Readings;
  /** Start a timed run: a fresh log, kept whole until `finishRun`. Drops
   *  are judged against the normal frame interval measured just before. */
  startRun: () => void;
  /** End the timed run: the one-line summary of exactly `durationMs` from
   *  its start, VOID if the page was hidden at any point. */
  finishRun: (durationMs: number) => string;
  stop: () => void;
}

export function startPerfMeter(): PerfMeterHandle {
  const longFramesSupported =
    typeof PerformanceObserver !== "undefined" &&
    "supportedEntryTypes" in PerformanceObserver &&
    PerformanceObserver.supportedEntryTypes.includes("long-animation-frame");
  const newLog = () => newPerfLog(performance.now(), longFramesSupported);
  let log = newLog();
  current = log;

  let run: { normalFrameMs: number | null; voided: boolean } | null = null;
  const onVisibility = () => {
    if (run && document.visibilityState === "hidden") run.voided = true;
  };
  document.addEventListener("visibilitychange", onVisibility);

  let frameId = requestAnimationFrame(function tick(frameTime) {
    log.frames.push(frameTime);
    frameId = requestAnimationFrame(tick);
  });

  const pushLongFrames = (entries: PerformanceEntryList) => {
    for (const entry of entries) {
      log.longFrames.push({
        start: entry.startTime,
        end: entry.startTime + entry.duration,
      });
    }
  };
  let observer: PerformanceObserver | null = null;
  if (longFramesSupported) {
    observer = new PerformanceObserver((list) => {
      pushLongFrames(list.getEntries());
    });
    observer.observe({ type: "long-animation-frame" });
  }

  // markHighlight pushes into `current`, so a replaced log is re-published.
  const replace = (next: PerfLog) => {
    log = next;
    current = next;
  };

  return {
    read: () => {
      const now = performance.now();
      replace(trimLog(log, now - ROLLING_MS));
      return readWindow(log, log.startedAt, now, wordTrailCopyCount());
    },
    startRun: () => {
      const now = performance.now();
      const normalFrameMs = medianFrameMs(log, now - ROLLING_MS, now);
      run = {
        normalFrameMs,
        voided: document.visibilityState === "hidden",
      };
      replace(newLog());
    },
    finishRun: (durationMs) => {
      if (observer) pushLongFrames(observer.takeRecords());
      const readings = readWindow(
        log,
        log.startedAt,
        log.startedAt + durationMs,
        wordTrailCopyCount(),
        run?.normalFrameMs ?? null,
      );
      const summary = formatSummary(readings, run?.voided ?? false);
      run = null;
      return summary;
    },
    stop: () => {
      cancelAnimationFrame(frameId);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (current === log) current = null;
    },
  };
}
