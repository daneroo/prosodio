import { describe, expect, test } from "bun:test";

import { alignConfig } from "@prosodio/align";

import { formatSteps, parseSteps } from "./steps.ts";

describe("parseSteps", () => {
  test("phrase lengths in order, with optional gap limits", () => {
    expect(parseSteps("6,4,3:60")).toEqual([
      { phraseLength: 6 },
      { phraseLength: 4 },
      { phraseLength: 3, gapLimit: 60 },
    ]);
  });

  test('"shipped" is the list the player uses', () => {
    expect(parseSteps("shipped")).toBe(alignConfig.steps);
  });

  test.each(["", "6,", "0", "-4", "six", "6:", "6:x", "3:60:2"])(
    "refuses %p",
    (text) => {
      expect(() => parseSteps(text)).toThrow("not a list of steps");
    },
  );
});

test("formatSteps writes what parseSteps reads", () => {
  for (const text of ["6", "6,4,3:60,2:10"]) {
    expect(formatSteps(parseSteps(text))).toBe(text);
  }
});
