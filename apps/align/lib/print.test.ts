import { describe, expect, test } from "bun:test";
import type { MeasuredWithWrongBook } from "@prosodio/align/chance";
import type { JudgedDraw } from "@prosodio/align/draw";
import { gapSizes, type BookCounts } from "@prosodio/align/evaluation";
import {
  bookLine,
  chanceLines,
  comparisonLines,
  drawLine,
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

function change(
  base: string,
  before: number,
  after: number,
  english = true,
): NamedChange {
  return {
    base,
    before: counts(1000, [before], english),
    after: counts(1000, [after], english),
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

  test("English books without words have no matched share, not NaN", () => {
    const text = totalsLines([counts(0, [0, 0])], steps).join("\n");
    expect(text).toContain("  step 1 (6 words): +0 words, 0.00%");
    expect(text).not.toContain("NaN");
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

  test("books that aren't English are marked, the worst one too", () => {
    const lines = comparisonLines(
      [change("Livre", 500, 490, false), change("Book", 500, 510)],
      red,
    );
    expect(lines[0]).toBe("+1.00 points, 50.00% to 51.00%  Book");
    expect(lines[1]).toBe(
      "<red>-1.00 points, 50.00% to 49.00%  Livre (not English)  (10 earlier word pairs changed)</red>",
    );
    expect(lines).toContain("Worst book: -1.00 points, Livre (not English)");
  });

  test("no change: no book listed, no worst book", () => {
    const text = comparisonLines([change("Same", 500, 500)], red).join("\n");
    expect(text).not.toContain("Same");
    expect(text).not.toContain("Worst");
    expect(text).toContain("Books up: 0, down: 0, same VTT coverage: 1");
  });
});

describe("chanceLines", () => {
  const steps = [{ phraseLength: 6 }, { phraseLength: 2, gapLimit: 10 }];
  const none = { gaps: 0, withoutPartner: 0, realWords: 0, falseWords: 0 };
  /** Gaps of two sizes: many of 3 to 5 words, and few of 6 to 10. */
  const book = (english = true): MeasuredWithWrongBook => ({
    counts: counts(1000, [900, 20], english),
    laterSteps: [
      gapSizes.map((size) => {
        if (size.upTo === 5) {
          return {
            gaps: 1200,
            withoutPartner: 200,
            realWords: 800,
            falseWords: 4,
          };
        }
        if (size.upTo !== 10) return none;
        return { gaps: 60, withoutPartner: 50, realWords: 9, falseWords: 3 };
      }),
    ],
    wrongBookWords: 9,
  });
  const cells = (line: string) => line.trim().split(/\s{2,}/);

  test("a row per step and size, and no rate where few gaps had a partner", () => {
    const lines = chanceLines([book()], steps).map(cells);
    expect(lines).toContainEqual([
      "step 2 (2 words, gaps to 10)",
      ...["1,260", "250", "809", "7", "0.87%"],
    ]);
    expect(lines).toContainEqual([
      "3–5",
      ...["1,200", "200", "800", "4", "0.50%"],
    ]);
    expect(lines).toContainEqual([
      "6–10",
      ...["60", "50", "9", "3", "not available"],
    ]);
    expect(lines.flat()).not.toContain("11–20");
  });

  test("step 1 counts books; over a hundred of them give a rate", () => {
    const lines = chanceLines(Array(150).fill(book()), steps).map(cells);
    expect(lines).toContainEqual([
      "step 1 (6 words)",
      ...["150", "0", "135,000", "1,350", "1.00%"],
    ]);
  });

  test("books that aren't English only count in the last line", () => {
    const text = chanceLines([book(), book(false)], steps);
    expect(text[0]).toStartWith("English books only (1; 0 more left out");
    expect(text.at(-1)).toBe(
      "All 2 books (0 more left out): step 1 not available, step 2 0.87%",
    );
  });
});

test("a draw's line says how many were judged, not what the verdicts are", () => {
  const match = (id: string): JudgedDraw["matches"][number] => ({
    id,
    bookId: "b",
    base: "Book",
    timeSec: 0,
    gap: { vttWords: 2, epubWords: 2 },
    vtt: { before: "", matched: "", after: "" },
    epub: { before: "", matched: "", after: "" },
    verdicts: {},
  });
  const draw: JudgedDraw = {
    version: 1,
    root: "private",
    date: "",
    steps: [],
    step: 3,
    seed: 1,
    books: 2,
    spans: 5000,
    judges: ["astra", "opus"],
    invalid: [{ file: "third.json", problem: "<id>: a wrong match" }],
    matches: [
      {
        ...match("1"),
        verdicts: {
          astra: { verdict: "wrong", cause: "names" },
          opus: { verdict: "right" },
        },
        ruling: { verdict: "right" },
      },
      { ...match("2"), verdicts: { opus: { verdict: "right" } } },
    ],
  };
  expect(drawLine("private-step-3-seed-1", draw)).toBe(
    "private-step-3-seed-1: 2 of 5,000 spans, astra judged 1, opus judged 2, 1 ruled, third.json is invalid",
  );
});
