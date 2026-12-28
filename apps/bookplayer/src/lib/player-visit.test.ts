import { describe, expect, test } from "bun:test";

import {
  parseVisitTime,
  playerVisit,
  visitTimeWithin,
} from "#/lib/player-visit";

describe("the address's time", () => {
  test.each([
    ["a time", 12.5, 12.5],
    ["the start of the book", 0, 0],
    ["missing", undefined, undefined],
    ["negative", -1, undefined],
    ["a word", "soon", undefined],
    ["a clock time", "1:02:03", undefined],
    ["empty", "", undefined],
    ["given twice", [1, 2], undefined],
    ["null", null, undefined],
    ["true", true, undefined],
    ["not a number", Number.NaN, undefined],
    ["endless", Number.POSITIVE_INFINITY, undefined],
  ])("%s", (_name, raw, expected) => {
    expect(parseVisitTime(raw)).toBe(expected);
    expect(visitTimeWithin(raw, 100)).toBe(expected);
  });

  test("a time at or past the end opens the book normally", () => {
    expect(visitTimeWithin(99.9, 100)).toBe(99.9);
    expect(visitTimeWithin(100, 100)).toBeUndefined();
    expect(visitTimeWithin(5000, 100)).toBeUndefined();
    expect(visitTimeWithin(undefined, 100)).toBeUndefined();
  });

  test("any time is taken while the length isn't known", () => {
    expect(visitTimeWithin(5000, null)).toBe(5000);
  });
});

test("the link opens the book a hair into the moment", () => {
  expect(playerVisit("abc", 0, 10)).toEqual({
    to: "/player/$bookId",
    params: { bookId: "abc" },
    search: { at: 0.01 },
  });
  for (const sec of [1 / 3, 68.4, 1234.5678, 98765.4321]) {
    const { at } = playerVisit("abc", sec, 100_000)!.search;
    expect(at - sec).toBeGreaterThan(0.009);
    expect(at - sec).toBeLessThan(0.021);
    expect(String(at)).toMatch(/^\d+(\.\d\d?)?$/);
  }
});

describe("no link where the player would open at the saved audio position", () => {
  test("the end counts for the time in the address, not for the word's", () => {
    expect(playerVisit("abc", 9.98, 10)?.search.at).toBe(9.99);
    // 9.985 is before the end, and its address would say 10.
    expect(playerVisit("abc", 9.985, 10)).toBeNull();
    expect(playerVisit("abc", 9.995, 10)).toBeNull();
    expect(playerVisit("abc", 12, 10)).toBeNull();
  });

  test("nor while the length isn't known: any time could be past the end", () => {
    expect(playerVisit("abc", 0, null)).toBeNull();
  });
});
