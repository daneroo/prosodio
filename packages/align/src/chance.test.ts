import { describe, expect, test } from "bun:test";

import {
  bookChance,
  chanceRate,
  minimumPairs,
  sumChance,
  wrongBooks,
  type ChanceCounts,
  type MeasuredWithWrongBook,
} from "./chance.ts";
import { gapSizes, type BookCounts } from "./evaluation.ts";
import { matchWords } from "./matcher.ts";

const size = (label: string) => gapSizes.findIndex((s) => s.label === label);
const words = (text: string) => text.split(/\s+/).filter(Boolean);
const counts = (
  gaps: number,
  withoutPartner: number,
  realWords: number,
  falseWords: number,
): ChanceCounts => ({ gaps, withoutPartner, realWords, falseWords });
const none = counts(0, 0, 0, 0);

/** A book's two sides, and what its steps make of it. */
function measure(
  vttNorms: string[],
  epubNorms: string[],
  steps: Parameters<typeof matchWords>[2],
) {
  const { spans, steps: records } = matchWords(vttNorms, epubNorms, steps);
  return {
    records,
    chance: bookChance({ vttNorms, epubNorms }, spans, steps),
  };
}

describe("bookChance, on a book made to give known counts", () => {
  // Step 1 matches the parts in capitals, which leaves four gaps of 4 words
  // on both sides and one of 3 on 5.
  const anchor = (n: number) => words(`A${n} B${n} C${n} D${n} E${n} F${n}`);
  const vtt = [
    ...anchor(1),
    ...words("x red fox y"),
    ...anchor(2),
    ...words("u old man w"),
    ...anchor(3),
    ...words("p big dog q"),
    ...anchor(4),
    ...words("z one two"),
    ...anchor(5),
    ...words("k red fox l"),
    ...anchor(6),
  ];
  const epub = [
    ...anchor(1),
    ...words("a red fox b"), // real: red fox
    ...anchor(2),
    ...words("c new day d"), // real: nothing
    ...anchor(3),
    ...words("red fox big dog"), // real: big dog
    ...anchor(4),
    ...words("one two or three four"), // no other gap is 3 on 5 words
    ...anchor(5),
    ...words("old man e f"), // real: nothing
    ...anchor(6),
  ];
  const steps = [{ phraseLength: 6 }, { phraseLength: 2, gapLimit: 5 }];
  const { records, chance } = measure(vtt, epub, steps);

  test("real words are those of the gap's own text, false ones its partner's", () => {
    // Gap 1 gets the text of 3 ("red fox big dog"): red fox, 2 false words.
    // Gap 2 gets the text of 5 ("old man e f"): old man, 2 false words.
    // Gap 3 gets that of 1: nothing. Gap 5 gets that of 2: nothing.
    const expected = gapSizes.map(() => none);
    expected[size("3–5")] = counts(5, 1, 4, 4);
    expect(chance).toEqual([expected]);
  });

  test("the gap without a partner counts as one, its words don't", () => {
    // The step did gain "one two" there.
    expect(records[1]!.wordsGained).toBe(4 + 2);
  });
});

describe("the gaps a step is measured on", () => {
  const anchor = (n: number) => words(`A${n} B${n} C${n} D${n}`);
  /** Gaps with these texts on each side, between spans of the first step. */
  const book = (gaps: [vtt: string, epub: string][]) => ({
    vtt: [
      ...anchor(0),
      ...gaps.flatMap(([vtt], i) => [...words(vtt), ...anchor(i + 1)]),
    ],
    epub: [
      ...anchor(0),
      ...gaps.flatMap(([, epub], i) => [...words(epub), ...anchor(i + 1)]),
    ],
  });

  test("a phrase must fit on both sides", () => {
    const { vtt, epub } = book([
      ["one", "un deux trois"],
      ["one two three", "un"],
      ["one two", ""],
      ["one two", "un deux"],
    ]);
    const { chance } = measure(vtt, epub, [
      { phraseLength: 4 },
      { phraseLength: 2 },
    ]);
    expect(chance[0]![size("2")]).toEqual(counts(1, 1, 0, 0));
    expect(chance[0]!.reduce((n, c) => n + c.gaps, 0)).toBe(1);
  });

  test("sizes and the gap limit go by the longer side", () => {
    const { vtt, epub } = book([
      ["one two", "a b c d e f g h i j"],
      ["one two", "a b c d e f g h i j k"],
    ]);
    const steps = (gapLimit?: number) => [
      { phraseLength: 4 },
      { phraseLength: 2, gapLimit },
    ];
    const all = measure(vtt, epub, steps()).chance[0]!;
    expect(all[size("6–10")]!.gaps).toBe(1);
    expect(all[size("11–20")]!.gaps).toBe(1);
    const limited = measure(vtt, epub, steps(10)).chance[0]!;
    expect(limited[size("6–10")]!.gaps).toBe(1);
    expect(limited[size("11–20")]!.gaps).toBe(0);
  });

  test("a later step is measured on what the ones before it left", () => {
    const { vtt, epub } = book([
      ["x one two three y", "a one two three b"],
      ["x four five y z", "a four five b c"],
    ]);
    const { chance } = measure(vtt, epub, [
      { phraseLength: 4 },
      { phraseLength: 3 },
      { phraseLength: 2 },
    ]);
    expect(chance[0]![size("3–5")]).toEqual(counts(2, 0, 3, 0));
    // The first gap is now two of one word: no phrase of two fits.
    expect(chance[1]![size("3–5")]).toEqual(counts(1, 1, 0, 0));
  });
});

describe("several books", () => {
  /** A book of 100 words. */
  const book = (
    matched: number,
    later: ChanceCounts,
    { english = true, wrongBookWords = undefined as number | undefined } = {},
  ): MeasuredWithWrongBook => ({
    counts: {
      words: 100,
      english,
      steps: [{ wordsGained: matched, unmatchedByGapSize: [] }],
      secondsInLongGaps: 0,
    } satisfies BookCounts,
    laterSteps: [gapSizes.map((_, i) => (i === 2 ? later : none))],
    wrongBookWords,
  });

  test("totals add up the books, step 1 from the wrong books", () => {
    const totals = sumChance([
      book(90, counts(10, 1, 40, 2), { wrongBookWords: 3 }),
      book(80, counts(5, 5, 0, 0), { wrongBookWords: 0 }),
      book(70, counts(1, 0, 6, 1)),
    ]);
    expect(totals).toMatchObject({ books: 3, leftOut: 0 });
    const [first, second] = totals.steps;
    expect(first).toEqual({ total: counts(3, 1, 170, 3) });
    expect(second!.total).toEqual(counts(16, 6, 46, 3));
    expect(second!.bySize![2]).toEqual(counts(16, 6, 46, 3));
  });

  test("a book under 50% VTT coverage counts nowhere, one at 50% does", () => {
    const totals = sumChance([
      book(49, counts(7, 0, 7, 7)),
      book(50, counts(1, 0, 2, 0), { wrongBookWords: 1 }),
    ]);
    expect(totals).toMatchObject({ books: 1, leftOut: 1 });
    expect(totals.steps[0]!.total).toEqual(counts(1, 0, 50, 1));
    expect(totals.steps[1]!.total).toEqual(counts(1, 0, 2, 0));
  });

  test("the wrong book is another one, with enough VTT coverage, and English too", () => {
    const good = book(90, none);
    const low = book(10, none);
    const french = book(90, none, { english: false });
    expect(wrongBooks([good, low, good, french, good])).toEqual([
      2,
      undefined,
      4,
      undefined,
      0,
    ]);
  });
});

describe("chanceRate", () => {
  test("false words over real ones", () => {
    expect(chanceRate(counts(1000, 100, 400, 2))).toBe(0.005);
    expect(chanceRate(counts(1000, 0, 400, 0))).toBe(0);
  });

  test("not known where too few gaps had a partner", () => {
    const gaps = (paired: number) => counts(5000 + paired, 5000, 40, 2);
    expect(chanceRate(gaps(minimumPairs))).toBe(0.05);
    expect(chanceRate(gaps(minimumPairs - 1))).toBeUndefined();
  });

  test("not known where the right text matched nothing", () => {
    expect(chanceRate(counts(1000, 0, 0, 8))).toBeUndefined();
  });
});
