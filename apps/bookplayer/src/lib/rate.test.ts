import { describe, expect, test } from "bun:test";

import {
  MAX_RATE,
  MIN_RATE,
  canStepRate,
  parseStoredRate,
  snapRate,
  stepRate,
} from "./rate.ts";

describe("rate", () => {
  test("steps through every rate from 0.5 to 3.0 and back, exactly", () => {
    const up = [MIN_RATE];
    while (canStepRate(up.at(-1)!).up) up.push(stepRate(up.at(-1)!, 1));
    // Two decimals at most: 1.7, never 1.7000000000000002.
    expect(up).toEqual(
      Array.from({ length: 51 }, (_, i) => Number((0.5 + i * 0.05).toFixed(2))),
    );
    const down = [MAX_RATE];
    while (canStepRate(down.at(-1)!).down)
      down.push(stepRate(down.at(-1)!, -1));
    expect(down).toEqual([...up].reverse());
  });

  test("stops at both ends", () => {
    expect(stepRate(0.5, -1)).toBe(0.5);
    expect(stepRate(3, 1)).toBe(3);
  });

  test("snaps a measured rate to the nearest step", () => {
    expect(snapRate(1.27)).toBe(1.25);
    expect(snapRate(1.28)).toBe(1.3);
  });

  test("keeps a stored rate, those of the earlier fixed cycle included", () => {
    for (const rate of [0.75, 1, 1.25, 1.5, 1.75, 2, 1.7]) {
      expect(parseStoredRate(String(rate))).toBe(rate);
    }
  });

  test("brings a stored rate that is not a step, or out of range, to one", () => {
    expect(parseStoredRate("1.27")).toBe(1.25);
    expect(parseStoredRate("0.1")).toBe(0.5);
    expect(parseStoredRate("9")).toBe(3);
  });

  test("defaults to 1 when missing or garbled", () => {
    for (const raw of [null, "", " ", "abc", "Infinity"]) {
      expect(parseStoredRate(raw)).toBe(1);
    }
  });
});
