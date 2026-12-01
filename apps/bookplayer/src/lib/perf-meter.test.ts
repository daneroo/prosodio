import { describe, expect, test } from "bun:test";

import {
  formatRow,
  formatSummary,
  medianFrameMs,
  newPerfLog,
  quantile,
  readWindow,
  trimLog,
} from "./perf-meter.ts";
import type { PerfLog } from "./perf-meter.ts";

/** A log with `count` frames `intervalMs` apart from `from`. */
function steadyFrames(
  log: PerfLog,
  count: number,
  intervalMs: number,
  from = 0,
): number {
  let t = from;
  for (let i = 0; i < count; i++) {
    log.frames.push(t);
    t += intervalMs;
  }
  return t - intervalMs;
}

describe("quantile", () => {
  test("interpolates between ranks; null when empty", () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([7], 0.95)).toBe(7);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(quantile(hundred, 0.5)).toBeCloseTo(50.5);
    expect(quantile(hundred, 0.95)).toBeCloseTo(95.05);
  });
});

describe("fps and dropped frames", () => {
  test("a steady 60 Hz is 60 fps, nothing dropped", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 61, 1000 / 60);
    const r = readWindow(log, 0, last, 0);
    expect(r.fps).toBeCloseTo(60);
    expect(r.frameMs).toBeCloseTo(16.667, 2);
    expect(r.dropped).toBe(0);
  });

  test("a steady 120 Hz is 120 fps, nothing dropped (not judged against 16.7 ms)", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 121, 1000 / 120);
    const r = readWindow(log, 0, last, 0);
    expect(r.fps).toBeCloseTo(120);
    expect(r.frameMs).toBeCloseTo(8.333, 2);
    expect(r.dropped).toBe(0);
  });

  test("60 Hz: a 50 ms interval drops 2 frames", () => {
    const log = newPerfLog(0, true);
    // 10 steady frames, then one 50 ms stall, then 10 more.
    const mid = steadyFrames(log, 10, 1000 / 60);
    steadyFrames(log, 10, 1000 / 60, mid + 50);
    const r = readWindow(log, 0, 1000, 0);
    expect(r.dropped).toBe(2);
  });

  test("120 Hz: the same 25 ms stall drops 2 frames, but is no drop at 60 Hz", () => {
    const at120 = newPerfLog(0, true);
    const mid120 = steadyFrames(at120, 10, 1000 / 120);
    steadyFrames(at120, 10, 1000 / 120, mid120 + 25);
    expect(readWindow(at120, 0, 1000, 0).dropped).toBe(2);

    const at60 = newPerfLog(0, true);
    const mid60 = steadyFrames(at60, 10, 1000 / 60);
    steadyFrames(at60, 10, 1000 / 60, mid60 + 25);
    expect(readWindow(at60, 0, 1000, 0).dropped).toBe(0);
  });

  test("slight jitter under 1.5 intervals is not a drop", () => {
    const log = newPerfLog(0, true);
    for (const t of [0, 16.7, 33.4, 55, 66.8, 83.5]) log.frames.push(t);
    expect(readWindow(log, 0, 100, 0).dropped).toBe(0);
  });

  test("a long foreground stall counts: drops and lower fps", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 31, 1000 / 60);
    const end = steadyFrames(log, 31, 1000 / 60, last + 2000);
    const r = readWindow(log, 0, end, 0, 1000 / 60);
    expect(r.dropped).toBeGreaterThanOrEqual(119);
    expect(r.fps).toBeLessThan(30);
  });

  test("a sustained slowdown to 30 fps drops every other frame against a 60 Hz normal", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 61, 1000 / 30);
    const r = readWindow(log, 0, last, 0, 1000 / 60);
    expect(r.fps).toBeCloseTo(30);
    expect(r.dropped).toBe(60);
    // Judged against its own median, the same slowdown would hide.
    expect(readWindow(log, 0, last, 0).dropped).toBe(0);
  });

  test("WebKit's 1 ms-rounded 60 Hz cadence (16/17/17) is no drop", () => {
    const log = newPerfLog(0, false);
    let t = 0;
    for (let i = 0; i < 180; i++) {
      log.frames.push(t);
      t += [16, 17, 17][i % 3] ?? 17;
    }
    const r = readWindow(log, 0, t, 0, 1000 / 60);
    expect(r.dropped).toBe(0);
    expect(r.fps).toBeCloseTo(60, 0);
  });

  test("the normal frame interval is the median interval of an idle window", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 121, 1000 / 120);
    expect(medianFrameMs(log, 0, last)).toBeCloseTo(8.333, 2);
    expect(medianFrameMs(newPerfLog(0, true), 0, 100)).toBeNull();
  });

  test("fewer than two frames: no fps", () => {
    const log = newPerfLog(0, true);
    expect(readWindow(log, 0, 100, 0).fps).toBeNull();
    log.frames.push(10);
    const r = readWindow(log, 0, 100, 0);
    expect(r.fps).toBeNull();
    expect(r.frameMs).toBeNull();
    expect(r.dropped).toBe(0);
  });
});

describe("highlight-to-frame", () => {
  test("median and 95th percentile of the measured times", () => {
    const log = newPerfLog(0, true);
    for (let i = 1; i <= 100; i++) log.highlights.push({ at: i, ms: i });
    const r = readWindow(log, 0, 1000, 0);
    expect(r.highlightCount).toBe(100);
    expect(r.highlightMedianMs).toBeCloseTo(50.5);
    expect(r.highlightP95Ms).toBeCloseTo(95.05);
  });

  test("one outlier moves the p95 but not the median", () => {
    const log = newPerfLog(0, true);
    for (let i = 0; i < 19; i++) log.highlights.push({ at: i, ms: 10 });
    log.highlights.push({ at: 19, ms: 100 });
    const r = readWindow(log, 0, 1000, 0);
    expect(r.highlightMedianMs).toBe(10);
    expect(r.highlightP95Ms).toBeCloseTo(14.5);
  });

  test("no highlights: nothing to report", () => {
    const r = readWindow(newPerfLog(0, true), 0, 1000, 0);
    expect(r.highlightCount).toBe(0);
    expect(r.highlightMedianMs).toBeNull();
    expect(r.highlightP95Ms).toBeNull();
  });
});

describe("long-frame coverage", () => {
  test("share of the window covered by long animation frames", () => {
    const log = newPerfLog(0, true);
    log.longFrames.push({ start: 1000, end: 1100 }, { start: 3000, end: 3150 });
    expect(readWindow(log, 0, 5000, 0).longFramePct).toBeCloseTo(5);
  });

  test("a long frame straddling the window edge counts only its overlap", () => {
    const log = newPerfLog(0, true);
    log.longFrames.push({ start: 900, end: 1100 });
    expect(readWindow(log, 1000, 2000, 0).longFramePct).toBeCloseTo(10);
  });

  test("supported but quiet is 0%, not unavailable", () => {
    expect(readWindow(newPerfLog(0, true), 0, 5000, 0).longFramePct).toBe(0);
  });

  test("no source (Safari): unavailable, even with entries", () => {
    const log = newPerfLog(0, false);
    log.longFrames.push({ start: 1000, end: 1100 });
    const r = readWindow(log, 0, 5000, 0);
    expect(r.longFramePct).toBeNull();
    expect(formatRow("x", r)).toContain("long n/a");
    expect(formatSummary(r)).toContain("long-frame coverage n/a");
  });
});

describe("windows and reset", () => {
  test("a rolling window sees only its own span; the cumulative one sees all", () => {
    const log = newPerfLog(0, true);
    // 10 s at 60 Hz, then 10 s at 30 Hz.
    const mid = steadyFrames(log, 601, 1000 / 60);
    const last = steadyFrames(log, 301, 1000 / 30, mid + 1000 / 30);
    const rolling = readWindow(log, last - 5000, last, 0);
    const cumulative = readWindow(log, log.startedAt, last, 0);
    expect(rolling.fps).toBeCloseTo(30);
    expect(cumulative.fps).toBeGreaterThan(35);
    expect(cumulative.fps).toBeLessThan(55);
  });

  test("reset is a fresh log: no readings left over", () => {
    const log = newPerfLog(0, true);
    steadyFrames(log, 61, 1000 / 60);
    log.highlights.push({ at: 500, ms: 12 });
    const fresh = newPerfLog(1000, true);
    const r = readWindow(fresh, fresh.startedAt, 1000, 0);
    expect(r.fps).toBeNull();
    expect(r.dropped).toBe(0);
    expect(r.highlightCount).toBe(0);
    expect(r.longFramePct).toBe(0);
  });

  test("the word trail copy count is passed through", () => {
    const r = readWindow(newPerfLog(0, true), 0, 1000, 7);
    expect(r.wordTrailCopies).toBe(7);
    expect(formatSummary(r)).toContain("word trail copies 7");
  });
});

describe("formatting", () => {
  test("summary is one line", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 121, 1000 / 60);
    log.highlights.push({ at: 100, ms: 20 });
    const line = formatSummary(readWindow(log, 0, last, 0));
    expect(line).not.toContain("\n");
    expect(line).toContain("fps 60.0");
    expect(line).toContain("dropped 0");
    expect(line).toContain("p50 20.0ms");
  });

  test("a run hidden part of the way is marked VOID", () => {
    const r = readWindow(newPerfLog(0, true), 0, 1000, 0);
    expect(formatSummary(r, true)).toMatch(/^VOID/);
    expect(formatSummary(r)).not.toContain("VOID");
  });

  test("row marks missing values with a dash", () => {
    const row = formatRow("5s", readWindow(newPerfLog(0, true), 0, 1000, 0));
    expect(row).toContain("–fps");
    expect(row).toContain("h→f –/–ms");
  });
});

describe("trimLog", () => {
  test("drops everything before the cut and moves the start; keeps the rest", () => {
    const log = newPerfLog(0, true);
    steadyFrames(log, 100, 10); // frames at 0..990
    log.highlights.push({ at: 100, ms: 12 }, { at: 900, ms: 14 });
    log.longFrames.push({ start: 0, end: 60 }, { start: 880, end: 960 });
    const trimmed = trimLog(log, 500);
    expect(trimmed.startedAt).toBe(500);
    expect(trimmed.frames[0]).toBe(500);
    expect(trimmed.frames).toHaveLength(50);
    expect(trimmed.highlights).toEqual([{ at: 900, ms: 14 }]);
    expect(trimmed.longFrames).toEqual([{ start: 880, end: 960 }]);
  });

  test("readings over the kept window are unchanged by trimming", () => {
    const log = newPerfLog(0, true);
    const last = steadyFrames(log, 600, 1000 / 60);
    log.highlights.push({ at: 9000, ms: 20 });
    const before = readWindow(log, last - 5000, last, 0);
    const after = readWindow(trimLog(log, last - 5000), last - 5000, last, 0);
    expect(after).toEqual(before);
  });
});
