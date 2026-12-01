import { describe, expect, test } from "bun:test";

import {
  DEFAULT_TRAIL_PERSISTENCE_MS,
  MAX_TRAIL_PERSISTENCE_MS,
  parseStoredTrailPersistence,
  stepTrailPersistence,
} from "./trail-persistence.ts";

describe("trail persistence", () => {
  test("steps by 100 ms without drift", () => {
    let ms = DEFAULT_TRAIL_PERSISTENCE_MS;
    for (let i = 0; i < 3; i++) ms = stepTrailPersistence(ms, 1);
    expect(ms).toBe(1300);
    for (let i = 0; i < 7; i++) ms = stepTrailPersistence(ms, -1);
    expect(ms).toBe(600);
  });

  test("clamps at 0 and 5000", () => {
    expect(stepTrailPersistence(0, -1)).toBe(0);
    expect(stepTrailPersistence(100, -1)).toBe(0);
    expect(MAX_TRAIL_PERSISTENCE_MS).toBe(5000);
    expect(stepTrailPersistence(5000, 1)).toBe(5000);
    expect(stepTrailPersistence(4900, 1)).toBe(5000);
  });

  test("restores a stored value, including 0", () => {
    expect(parseStoredTrailPersistence("700")).toBe(700);
    expect(parseStoredTrailPersistence("0")).toBe(0);
    expect(parseStoredTrailPersistence("5000")).toBe(5000);
  });

  test("clamps an out-of-range stored value", () => {
    expect(parseStoredTrailPersistence("-300")).toBe(0);
    expect(parseStoredTrailPersistence("9000")).toBe(5000);
  });

  test("defaults to 1000 ms when missing or garbled", () => {
    expect(DEFAULT_TRAIL_PERSISTENCE_MS).toBe(1000);
    expect(parseStoredTrailPersistence(null)).toBe(1000);
    expect(parseStoredTrailPersistence("")).toBe(1000);
    expect(parseStoredTrailPersistence("abc")).toBe(1000);
  });
});
