import { describe, expect, test } from "bun:test";

import { formatSteps, formatThousands } from "./format.ts";

test("steps are written in order, with their gap limits", () => {
  const steps = [{ phraseLength: 6 }, { phraseLength: 3, gapLimit: 60 }];
  expect(formatSteps(steps)).toBe("6 · 3≤60");
});

describe("large counts for a histogram", () => {
  test.each([
    [0, "0"],
    [1600, "1,600"],
    [9999, "9,999"],
    [68_400, "68k"],
    [1_161_234, "1,161k"],
  ])("%d is %s", (count, text) => {
    expect(formatThousands(count)).toBe(text);
  });
});
