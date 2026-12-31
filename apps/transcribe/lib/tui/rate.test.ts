import { describe, expect, test } from "bun:test";

import { bookRate, formatRate, totalRate } from "./rate.ts";

const run = (audioSec: number | null, elapsedSec: number | null) => ({
  audioSec,
  elapsedSec,
});

describe("bookRate", () => {
  test.each([
    [run(6157.15, 91.825), 67.05],
    [run(3600, 3600), 1],
    [run(null, 60), null],
    [run(3600, null), null],
    [run(3600, 0), null],
  ])("%p → %p", (t, expected) => {
    const rate = bookRate(t);
    if (expected === null) expect(rate).toBeNull();
    else expect(rate).toBeCloseTo(expected, 2);
  });
});

describe("totalRate", () => {
  test.each([
    // total audio over total time, not the mean of the rates (60× and 20×)
    [[run(6000, 100), run(2000, 100)], 40],
    // unknown values are skipped
    [[run(6000, 100), run(null, 50), run(2000, null)], 60],
    [[run(null, 50)], null],
    [[], null],
  ])("%p → %p", (ts, expected) => {
    expect(totalRate(ts)).toBe(expected);
  });
});

describe("formatRate", () => {
  test.each([
    [67.05, "67×"],
    [66.5, "67×"],
    [66.49, "66×"],
    [1, "1×"],
    [1234.4, "1234×"],
    [null, "?"],
  ])("%p → %p", (rate, expected) => {
    expect(formatRate(rate)).toBe(expected);
  });
});
