import { describe, expect, test } from "bun:test";
import type { BookCounts } from "@prosodio/align/evaluation";
import {
  bookLine,
  comparisonLines,
  totalsLines,
  type NamedChange,
} from "./print.ts";

/** A book of so many words, with the words each step matched. */
function counts(words: number, gained: number[], english = true): BookCounts {
  let unmatched = words;
  return {
    words,
    english,
    steps: gained.map((wordsGained) => {
      unmatched -= wordsGained;
      return { wordsGained, unmatchedByGapSize: [0, 0, 0, 0, 0, 0, unmatched] };
    }),
    secondsInLongGaps: 7200,
  };
}

const red = (text: string) => `<red>${text}</red>`;

function change(base: string, before: number, after: number): NamedChange {
  return {
    base,
    before: counts(1000, [before]),
    after: counts(1000, [after]),
    pairsLost: Math.max(0, before - after),
    pairsMoved: 0,
  };
}

test("a book's line gives its coverage and what each step added", () => {
  expect(bookLine("Book", counts(1000, [900, 20]), 0.52)).toBe(
    "92.00% = 90.00% +2.00  0.5s  Book",
  );
  expect(bookLine("Livre", counts(1000, [900], false), 1)).toEndWith(
    "Livre (not English)",
  );
});

describe("totalsLines", () => {
  const steps = [{ phraseLength: 6 }, { phraseLength: 3, gapLimit: 60 }];

  test("the headline is English only and says so; all books come after", () => {
    const lines = totalsLines(
      [counts(1000, [900, 20]), counts(1000, [400, 0], false)],
      steps,
    );
    expect(lines).toEqual([
      "English books only (1): VTT coverage 92.00%, 920 of 1,000 words",
      "  step 1 (6 words): +900 words, 90.00%",
      "  step 2 (3 words, gaps to 60): +20 words, 92.00%",
      "  not matched: 80 words; by size of gap in words: 1: 0, 2: 0, 3–5: 0, 6–10: 0, 11–20: 0, 21–60: 0, over 60: 80",
      "  audio in gaps over 5 s: 2.0 h",
      "All 2 books, 1 not English: VTT coverage 66.00%, 1,320 of 2,000 words",
    ]);
  });

  test("without English books there is no headline number", () => {
    const [headline] = totalsLines([counts(1000, [400], false)], steps);
    expect(headline).toBe("No English books, so no headline VTT coverage");
  });
});

describe("comparisonLines", () => {
  test("only books that lose VTT coverage are red, and they come last", () => {
    const lines = comparisonLines(
      [change("Down", 500, 490), change("Up", 500, 510), change("Same", 9, 9)],
      red,
    );
    expect(lines.slice(0, 3)).toEqual([
      "+1.00 points, 50.00% to 51.00%  Up",
      "<red>-1.00 points, 50.00% to 49.00%  Down  (10 earlier word pairs changed)</red>",
      "English books only (3): VTT coverage 33.63% to 33.63% (0.00 points, 0 words); audio in gaps over 5 s: 6.0 h to 6.0 h",
    ]);
    expect(lines.slice(-3)).toEqual([
      "Books up: 1, down: 1, same VTT coverage: 1",
      "Worst book: -1.00 points, Down",
      "Earlier word pairs changed: 10 (10 lost, 0 moved to another ebook word)",
    ]);
  });

  test("a book whose words only moved is listed, though its VTT coverage is the same", () => {
    const moved = { ...change("Moved", 500, 500), pairsMoved: 3 };
    expect(comparisonLines([moved], red)[0]).toBe(
      "0.00 points, 50.00% to 50.00%  Moved  (3 earlier word pairs changed)",
    );
  });

  test("no change: no book listed, no worst book", () => {
    const text = comparisonLines([change("Same", 500, 500)], red).join("\n");
    expect(text).not.toContain("Same");
    expect(text).not.toContain("Worst");
    expect(text).toContain("Books up: 0, down: 0, same VTT coverage: 1");
  });
});
