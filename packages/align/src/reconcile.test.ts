import { describe, expect, test } from "bun:test";
import type { MatchedSpan } from "./contracts.ts";
import { reconcile } from "./reconcile.ts";

// The matcher only searches inside gaps, so no list of words reaches these
// refusals through it: the gate is tested here, on spans made by hand.
const span = (
  vttStart: number,
  vttEnd: number,
  epubStart: number,
  epubEnd: number,
): MatchedSpan => ({
  step: 1,
  vttStart,
  vttEnd,
  epubStart,
  epubEnd,
  evidence: { phrases: 1, extendedLeft: 0, extendedRight: 0 },
});

const bounds = { vttLength: 100, epubLength: 100 };
const earlier = [span(10, 20, 10, 20), span(40, 50, 40, 50)];

describe("reconcile", () => {
  test("a span inside a gap is added in order", () => {
    const added = span(25, 30, 25, 30);
    expect(reconcile(earlier, [added], bounds)).toEqual({
      accepted: [earlier[0]!, added, earlier[1]!],
      rejected: [],
    });
  });

  test.each([
    ["overlaps an accepted span (vtt)", span(15, 25, 60, 70)],
    ["overlaps an accepted span (epub)", span(60, 70, 15, 25)],
    ["crosses an accepted span", span(0, 5, 25, 30)],
    ["out of stream bounds", span(90, 105, 85, 100)],
    ["empty or inverted range", span(25, 25, 25, 26)],
  ])("refused: %s", (reason, refused) => {
    expect(reconcile(earlier, [refused], bounds)).toEqual({
      accepted: earlier,
      rejected: [{ span: refused, reason }],
    });
  });
});
