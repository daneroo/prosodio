import { describe, expect, test } from "bun:test";
import type { MatchedSpan } from "./contracts.ts";
import {
  audioBarAt,
  booksByVttCoverage,
  compareAlignments,
  countBook,
  gapSizeIndex,
  gapSizes,
  isEnglish,
  matchedWords,
  secondsInLongGaps,
  sumBooks,
  sumChanges,
  vttCoverage,
  vttCoverageBars,
  wordsOverTime,
  type BookChange,
  type BookCounts,
  type EvaluatedAlignment,
} from "./evaluation.ts";
import { computeGaps } from "./reconcile.ts";

/** Which bar a gap of this many transcript words belongs to. */
const bar = (label: string) => gapSizes.findIndex((s) => s.label === label);

/** `[step, vttStart, epubStart, width]` */
type SpanSpec = [number, number, number, number];

/**
 * A made-up alignment: one transcript word per second, the last cue ending
 * `tail` seconds after the last word starts.
 */
function alignment(
  size: { vtt: number; epub: number; tail?: number; model?: string },
  specs: SpanSpec[],
): EvaluatedAlignment {
  const spans = specs.map(
    ([step, vttStart, epubStart, width]): MatchedSpan => ({
      step,
      vttStart,
      vttEnd: vttStart + width,
      epubStart,
      epubEnd: epubStart + width,
      evidence: { phrases: 1, extendedLeft: 0, extendedRight: 0 },
    }),
  );
  const steps = [...new Set([1, ...spans.map((s) => s.step)])].sort();
  return {
    vtt: {
      words: Array.from({ length: size.vtt }, (_, i) => ({ timeSec: i })),
      cues: [{ endSec: size.vtt - 1 + (size.tail ?? 1) }],
      provenance: { model: size.model ?? "tiny.en" },
    },
    epub: { tokens: { length: size.epub } },
    spans,
    gaps: computeGaps(spans, { vttLength: size.vtt, epubLength: size.epub }),
    steps: steps.map((step) => ({
      step,
      wordsGained: spans
        .filter((s) => s.step === step)
        .reduce((n, s) => n + (s.vttEnd - s.vttStart), 0),
    })),
  };
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

describe("gap sizes", () => {
  test("every size from one word up belongs to one bar, limits included", () => {
    const labels = [1, 2, 3, 5, 6, 10, 11, 20, 21, 60, 61, 5000].map(
      (words) => gapSizes[gapSizeIndex(words)]!.label,
    );
    expect(labels).toEqual([
      "1",
      "2",
      "3–5",
      "3–5",
      "6–10",
      "6–10",
      "11–20",
      "11–20",
      "21–60",
      "21–60",
      "over 60",
      "over 60",
    ]);
  });
});

describe("countBook", () => {
  test("counts the words, and what each step gained and left unmatched", () => {
    // Step 1 leaves gaps of 10 and 1 words; step 2 fills 4 in the first one,
    // leaving 2 and 4 words.
    const counts = countBook(
      alignment({ vtt: 31, epub: 31 }, [
        [1, 0, 0, 10],
        [2, 12, 12, 4],
        [1, 20, 20, 10],
      ]),
    );
    expect(counts.words).toBe(31);
    expect(counts.steps.map((s) => s.wordsGained)).toEqual([20, 4]);

    const [first, last] = counts.steps.map((s) => s.unmatchedByGapSize);
    expect(first![bar("6–10")]).toBe(10);
    expect(first![bar("1")]).toBe(1);
    expect(sum(first!)).toBe(31 - 20);
    expect(last![bar("2")]).toBe(2);
    expect(last![bar("3–5")]).toBe(4);
    expect(last![bar("1")]).toBe(1);
    expect(sum(last!)).toBe(31 - 24);
  });

  test("sizes are the transcript's words, however long the ebook side is", () => {
    const counts = countBook(
      alignment({ vtt: 21, epub: 520 }, [
        [1, 0, 0, 10],
        [1, 11, 510, 10],
      ]),
    );
    const bars = counts.steps[0]!.unmatchedByGapSize;
    expect(bars[bar("1")]).toBe(1);
    expect(sum(bars)).toBe(1);
  });

  test("a gap with only ebook words adds nothing", () => {
    const counts = countBook(
      alignment({ vtt: 20, epub: 60 }, [
        [1, 0, 0, 10],
        [1, 10, 50, 10],
      ]),
    );
    expect(sum(counts.steps[0]!.unmatchedByGapSize)).toBe(0);
    expect(counts.secondsInLongGaps).toBe(0);
  });

  test("nothing matched: the whole transcript is one gap", () => {
    const counts = countBook(alignment({ vtt: 100, epub: 100 }, []));
    expect(counts.steps[0]!.unmatchedByGapSize[bar("over 60")]).toBe(100);
    expect(counts.secondsInLongGaps).toBe(100);
  });

  test("an empty transcript has zero of everything", () => {
    const empty = alignment({ vtt: 0, epub: 10 }, []);
    const counts = countBook({ ...empty, vtt: { words: [], cues: [] } });
    expect(counts.words).toBe(0);
    expect(counts.secondsInLongGaps).toBe(0);
    expect(vttCoverage(counts)).toBe(0);
  });
});

describe("secondsInLongGaps", () => {
  const seconds = (a: EvaluatedAlignment) => secondsInLongGaps(a.gaps, a.vtt);

  test("a gap runs until the next matched word; five seconds isn't long yet", () => {
    const withGapOf = (words: number) =>
      alignment({ vtt: 20 + words, epub: 20 + words }, [
        [1, 0, 0, 10],
        [1, 10 + words, 10 + words, 10],
      ]);
    expect(seconds(withGapOf(5))).toBe(0);
    expect(seconds(withGapOf(6))).toBe(6);
  });

  test("a gap at the end runs to the end of the last cue", () => {
    // Three words, the last one starting 2 s in and its cue ending 28 s later.
    const atEnd = alignment({ vtt: 13, epub: 13, tail: 28 }, [[1, 0, 0, 10]]);
    expect(seconds(atEnd)).toBe(2 + 28);
  });

  test("only ebook words left at the end take no time", () => {
    const atEnd = alignment({ vtt: 10, epub: 90, tail: 28 }, [[1, 0, 0, 10]]);
    expect(seconds(atEnd)).toBe(0);
  });
});

describe("words over time", () => {
  // One word per second, bars of 10 seconds.
  const bars = (a: EvaluatedAlignment) =>
    wordsOverTime(a, 10).map(({ words, foundByStep, unmatched }) => [
      words,
      ...foundByStep,
      unmatched,
    ]);

  test("a gap across two bars counts in both, each word at its own time", () => {
    const across = alignment({ vtt: 30, epub: 30 }, [
      [1, 0, 0, 7],
      [2, 14, 14, 6],
      [1, 20, 20, 10],
    ]);
    // Words 7 to 13 aren't matched: three before 0:10, four after.
    expect(bars(across)).toEqual([
      [10, 7, 0, 3],
      [10, 0, 6, 4],
      [10, 10, 0, 0],
    ]);
  });

  test("a gap at the end of the book is in the last bars", () => {
    // 25 words; the last cue goes on until 0:58.
    const atEnd = alignment({ vtt: 25, epub: 25, tail: 34 }, [[1, 0, 0, 18]]);
    expect(bars(atEnd)).toEqual([
      [10, 10, 0],
      [10, 8, 2],
      [5, 0, 5],
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ]);
  });

  test("adds up to the counts of the book, whatever the bars' length", () => {
    const book = alignment({ vtt: 97, epub: 120, tail: 3 }, [
      [1, 4, 6, 20],
      [2, 27, 30, 5],
      [1, 40, 60, 31],
    ]);
    const counts = countBook(book);
    for (const secondsPerBar of [1, 7, 10, 60, 1000]) {
      const over = wordsOverTime(book, secondsPerBar);
      expect(sum(over.map((bar) => bar.words))).toBe(counts.words);
      expect(
        counts.steps.map((_, i) => sum(over.map((bar) => bar.foundByStep[i]!))),
      ).toEqual(counts.steps.map((step) => step.wordsGained));
      expect(sum(over.map((bar) => bar.unmatched))).toBe(
        sum(counts.steps.at(-1)!.unmatchedByGapSize),
      );
    }
  });

  test("a cue can go on past the start and the end of the last one", () => {
    const overlapping = {
      ...alignment({ vtt: 3, epub: 3 }, [[1, 0, 0, 1]]),
      vtt: {
        words: [{ timeSec: 8 }, { timeSec: 14 }, { timeSec: 9 }],
        cues: [{ endSec: 20 }, { endSec: 9.5 }],
      },
    };
    expect(bars(overlapping)).toEqual([
      [2, 1, 1],
      [1, 0, 1],
    ]);
  });

  test("a moment on the line belongs to the bar it starts", () => {
    expect([0, 9.99, 10].map((sec) => audioBarAt(sec, 10))).toEqual([0, 0, 1]);
  });
});

describe("isEnglish", () => {
  test("an English-only model's name ends in .en", () => {
    expect(isEnglish({ model: "tiny.en" })).toBe(true);
    expect(isEnglish({ model: "small" })).toBe(false);
  });

  test("a transcript without a header isn't known to be English", () => {
    expect(isEnglish(undefined)).toBe(false);
  });
});

describe("sumBooks", () => {
  const small = countBook(
    alignment({ vtt: 20, epub: 20 }, [
      [1, 0, 0, 10],
      [2, 12, 12, 8],
    ]),
  );
  const large = countBook(
    alignment({ vtt: 100, epub: 100 }, [
      [1, 0, 0, 10],
      [2, 90, 90, 4],
    ]),
  );

  test("totals are the sum of the books, step by step and bar by bar", () => {
    const totals = sumBooks([small, large]);
    expect(totals.books).toBe(2);
    expect(totals.words).toBe(120);
    expect(totals.steps.map((s) => s.wordsGained)).toEqual([20, 12]);
    expect(matchedWords(totals)).toBe(32);
    expect(totals.secondsInLongGaps).toBe(
      small.secondsInLongGaps + large.secondsInLongGaps,
    );
    expect(sum(totals.steps.at(-1)!.unmatchedByGapSize)).toBe(120 - 32);
  });

  test("coverage is total matched words over total words, not a mean", () => {
    expect(vttCoverage(sumBooks([small, large]))).toBe(32 / 120);
  });

  test("the books themselves are left as they were", () => {
    const before = structuredClone(small);
    sumBooks([small, large]);
    expect(small).toEqual(before);
  });

  test("no books add up to nothing", () => {
    const totals = sumBooks([]);
    expect(totals).toMatchObject({ books: 0, words: 0, steps: [] });
    expect(vttCoverage(totals)).toBe(0);
  });
});

describe("compareAlignments", () => {
  const size = { vtt: 40, epub: 60 };
  const two = alignment(size, [
    [1, 0, 0, 10],
    [2, 20, 20, 4],
  ]);

  test("an alignment compared with itself has no change", () => {
    const change = compareAlignments(two, two);
    expect(change).toMatchObject({ pairsLost: 0, pairsMoved: 0 });
    expect(change.after).toEqual(change.before);
  });

  test("words only the first one matched are lost pairs", () => {
    const one = alignment(size, [[1, 0, 0, 10]]);
    const change = compareAlignments(two, one);
    expect(change).toMatchObject({ pairsLost: 4, pairsMoved: 0 });
    expect(matchedWords(change.before)).toBe(14);
    expect(matchedWords(change.after)).toBe(10);
  });

  test("a word matched to another ebook word is moved, not lost", () => {
    const elsewhere = alignment(size, [
      [1, 0, 0, 10],
      [2, 20, 30, 4],
    ]);
    const change = compareAlignments(two, elsewhere);
    expect(change).toMatchObject({ pairsLost: 0, pairsMoved: 4 });
  });

  test("new pairs change no earlier one", () => {
    const more = alignment(size, [
      [1, 0, 0, 10],
      [2, 20, 20, 4],
      [3, 26, 26, 3],
    ]);
    expect(compareAlignments(two, more)).toMatchObject({
      pairsLost: 0,
      pairsMoved: 0,
    });
  });
});

describe("sumChanges", () => {
  /** A book of 100 words, matched before and after. */
  const change = (before: number, after: number, words = 100): BookChange => {
    const counts = (matched: number): BookCounts => ({
      words,
      english: true,
      steps: [
        { wordsGained: matched, unmatchedByGapSize: gapSizes.map(() => 0) },
      ],
      secondsInLongGaps: 0,
    });
    return {
      before: counts(before),
      after: counts(after),
      pairsLost: Math.max(0, before - after),
      pairsMoved: 0,
    };
  };

  test("totals both sides, books up and down, and pairs changed", () => {
    const totals = sumChanges([change(50, 60), change(50, 45), change(7, 7)]);
    expect(vttCoverage(totals.before)).toBe(107 / 300);
    expect(vttCoverage(totals.after)).toBe(112 / 300);
    expect(totals).toMatchObject({ up: 1, down: 1, pairsLost: 5 });
  });

  test("the worst book is the lowest change in coverage, not in words", () => {
    const long = change(5000, 4990, 10_000);
    const short = change(50, 45);
    expect(sumChanges([change(1, 9), long, short]).worst).toBe(short);
  });

  test("no books, no worst book", () => {
    expect(sumChanges([]).worst).toBeUndefined();
  });
});

describe("books by VTT coverage", () => {
  const steps = (...gained: number[]) =>
    gained.map((wordsGained) => ({ wordsGained, unmatchedByGapSize: [] }));
  const barOf = (words: number, matched: number) => {
    const bars = booksByVttCoverage([{ words, steps: steps(matched) }], 1);
    expect(sum(bars)).toBe(1);
    return vttCoverageBars[bars.indexOf(1)]!;
  };

  test("every book is in one bar, limits included", () => {
    expect(barOf(100, 0)).toBe("<85%");
    expect(barOf(10_000, 8499)).toBe("<85%");
    // Every whole percent, where rounding could put it one bar too low.
    for (let percent = 85; percent < 96; percent++) {
      for (const words of [100, 700, 1100, 30_000]) {
        expect(barOf(words, (words * percent) / 100)).toBe(`${percent}%`);
      }
    }
    expect(barOf(10_000, 9599)).toBe("95%");
    expect(barOf(100, 96)).toBe("96%+");
    expect(barOf(100, 100)).toBe("96%+");
  });

  test("a book without words is in the lowest bar", () => {
    expect(barOf(0, 0)).toBe("<85%");
  });

  test("counts only the steps done", () => {
    const books = [{ words: 100, steps: steps(86, 2, 9) }];
    const bars = [1, 2, 3].map(
      (done) => vttCoverageBars[booksByVttCoverage(books, done).indexOf(1)],
    );
    expect(bars).toEqual(["86%", "88%", "96%+"]);
  });
});
