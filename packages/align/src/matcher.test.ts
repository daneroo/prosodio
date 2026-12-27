import { describe, expect, test } from "bun:test";
import type { MatchedSpan, MatchingStep } from "./contracts.ts";
import { matchWords } from "./matcher.ts";

const words = (s: string) => s.split(" ").filter((w) => w.length > 0);
const ranges = (spans: readonly MatchedSpan[]) =>
  spans.map((s) => [s.vttStart, s.vttEnd, s.epubStart, s.epubEnd]);

/** Lines around a gap: long enough for step 1 to match, unique everywhere. */
const BEFORE = words("alpha beta gamma delta epsilon zeta eta");
const AFTER = words("one two three four five six seven");
const anchored = (between: string) => [...BEFORE, ...words(between), ...AFTER];
const GAP_AT = BEFORE.length;

const SIX: MatchingStep = { phraseLength: 6 };

describe("one step", () => {
  test("identical texts become one full-width span", () => {
    const text = words("the quick brown fox jumps over a lazy dog today");
    const { spans, gaps } = matchWords(text, [...text], [SIX]);
    expect(ranges(spans)).toEqual([[0, 10, 0, 10]]);
    expect(spans[0]!.step).toBe(1);
    expect(spans[0]!.evidence.phrases).toBe(5);
    expect(gaps).toEqual([]);
  });

  test("an insertion on one side splits the span around it", () => {
    const { spans, gaps } = matchWords(anchored(""), anchored("inserted"), [
      SIX,
    ]);
    expect(ranges(spans)).toEqual([
      [0, 7, 0, 7],
      [7, 14, 8, 15],
    ]);
    // Empty on the transcript side, still a gap.
    expect(gaps).toEqual([
      { vttStart: 7, vttEnd: 7, epubStart: 7, epubEnd: 8 },
    ]);
  });

  test("a phrase that repeats on either side is never a match by itself", () => {
    const refrain = words("a b c d e f");
    const twice = [...refrain, "x", ...refrain, "y"];
    expect(matchWords(refrain, twice, [SIX]).spans).toEqual([]);
    expect(matchWords(twice, refrain, [SIX]).spans).toEqual([]);
  });

  test("a span extends over matching words no unique phrase covers", () => {
    const vtt = words("a b c d e a b c x q r s");
    const epub = words("a b c d e a b c y q r s");
    const { spans } = matchWords(vtt, epub, [{ phraseLength: 3 }]);
    // "a b c" repeats, so the first a and the last c are only reached by
    // extending: one word on each side.
    expect(ranges(spans)).toEqual([
      [0, 8, 0, 8],
      [9, 12, 9, 12],
    ]);
    expect(spans[0]!.evidence).toEqual({
      phrases: 4,
      extendedLeft: 1,
      extendedRight: 1,
    });
  });

  test("matches keep the order of both texts when a block moved", () => {
    const a = words("alpha beta gamma delta epsilon zeta");
    const b = words("one two three four five six");
    const c = words("red orange yellow green blue indigo");
    const vtt = [...a, ...b, ...c];
    const epub = [...b, ...c, ...a];
    // b and c are the longer ordered part; the moved a is left unmatched.
    expect(ranges(matchWords(vtt, epub, [SIX]).spans)).toEqual([
      [6, 18, 0, 12],
    ]);
  });

  test("gaps cover what is left before, between and after the spans", () => {
    const vtt = ["v0", ...anchored("v1 v2"), "v3"];
    const epub = ["e0", "e1", ...anchored("e2"), "e3", "e4"];
    const { gaps } = matchWords(vtt, epub, [SIX]);
    expect(gaps).toEqual([
      { vttStart: 0, vttEnd: 1, epubStart: 0, epubEnd: 2 },
      { vttStart: 8, vttEnd: 10, epubStart: 9, epubEnd: 10 },
      { vttStart: 17, vttEnd: 18, epubStart: 17, epubEnd: 19 },
    ]);
  });
});

describe("where spans meet", () => {
  const three = [{ phraseLength: 3 }];

  test("spans that grow until they touch become one", () => {
    // "a a a" repeats, so the middle is only reached by extending.
    const text = words("p q r a a a a a s t u");
    expect(ranges(matchWords(text, text, three).spans)).toEqual([
      [0, 11, 0, 11],
    ]);
  });

  test("two phrases sharing a word: the later one gives it up", () => {
    // "a b c" and "c d e" both hold the transcript's only c.
    const { spans } = matchWords(
      words("a b c d e"),
      words("a b c c d e"),
      three,
    );
    expect(ranges(spans)).toEqual([
      [0, 3, 0, 3],
      [3, 5, 4, 6],
    ]);
  });

  test("a span does not grow into the next one", () => {
    // The word after "a b c" is x on both sides, but it starts "x y z".
    const { spans } = matchWords(
      words("b c x q a b c x y z"),
      words("b c x w a b c x x y z"),
      three,
    );
    expect(ranges(spans)).toEqual([
      [4, 7, 4, 7],
      [7, 10, 8, 11],
    ]);
  });

  test("a later step does not grow past either edge of its gap", () => {
    // Next to the transcript's gap are eta and one, which step 1 matched; the
    // ebook repeats both inside its gap.
    const { spans } = matchWords(
      anchored("red green blue"),
      anchored("e0 eta red green blue one e1"),
      [SIX, ...three],
    );
    expect(ranges(spans)).toEqual([
      [0, 7, 0, 7],
      [7, 10, 9, 12],
      [10, 17, 14, 21],
    ]);
  });
});

describe("a list of steps", () => {
  const vtt = anchored("v0 red green blue v1 v2");
  const epub = anchored("e0 e1 red green blue e2");
  const added = [GAP_AT + 1, GAP_AT + 4, GAP_AT + 2, GAP_AT + 5];

  test("a later step only adds, and each span names its step", () => {
    const first = matchWords(vtt, epub, [SIX]);
    const both = matchWords(vtt, epub, [SIX, { phraseLength: 3 }]);
    expect(both.spans.filter((s) => s.step === 1)).toEqual(first.spans);
    expect(ranges(both.spans.filter((s) => s.step === 2))).toEqual([added]);
    expect(both.spans.map((s) => s.step)).toEqual([1, 2, 1]);
  });

  test("each of three steps keeps what the ones before it found", () => {
    const steps = [SIX, { phraseLength: 3 }, { phraseLength: 2 }];
    const texts = [
      anchored("v0 red green blue v1 k l v2"),
      anchored("e0 red green blue e1 e2 k l e3"),
    ] as const;
    const all = matchWords(...texts, steps);
    expect(all.spans.map((s) => s.step)).toEqual([1, 2, 3, 1]);
    expect(all.steps.map((r) => r.wordsGained)).toEqual([14, 3, 2]);
    for (const n of [1, 2]) {
      const earlier = matchWords(...texts, steps.slice(0, n));
      expect(all.spans.filter((s) => s.step <= n)).toEqual(earlier.spans);
      expect(all.steps.slice(0, n)).toEqual(earlier.steps);
    }
  });

  test("a later step needs the phrase to be unique in its gap only", () => {
    // "red green blue" also occurs before the first span, on both sides.
    const echo = words("red green blue x");
    const { spans } = matchWords(
      [...echo, ...vtt],
      [...words("red green blue y"), ...epub],
      [SIX, { phraseLength: 3 }],
    );
    expect(ranges(spans.filter((s) => s.step === 2))).toEqual([
      [0, 3, 0, 3],
      added.map((at) => at + echo.length),
    ]);
  });

  test("a later step never matches across an earlier span", () => {
    // The phrase is before the first span in one text, after the last in the
    // other: matching it would break the order.
    const phrase = words("red green blue");
    const { spans } = matchWords(
      [...phrase, ...anchored("")],
      [...anchored(""), ...phrase],
      [SIX, { phraseLength: 3 }],
    );
    expect(spans.map((s) => s.step)).toEqual([1]);
  });

  test("each record gives its step, spans, words gained and VTT coverage after", () => {
    const steps = [SIX, { phraseLength: 3, gapLimit: 6 }];
    const result = matchWords(vtt, epub, steps);
    expect(result.steps).toEqual([
      { step: 1, phraseLength: 6, spans: 2, wordsGained: 14, vttCoverage: 0.7 },
      {
        step: 2,
        phraseLength: 3,
        gapLimit: 6,
        spans: 1,
        wordsGained: 3,
        vttCoverage: 17 / 20,
      },
    ]);
  });

  test("recorded steps can be run again, and are numbered anew", () => {
    const { steps } = matchWords(vtt, epub, [SIX, { phraseLength: 3 }]);
    const again = matchWords(vtt, epub, steps.slice(1));
    expect(again.steps[0]).toMatchObject({ step: 1, phraseLength: 3 });
    expect(new Set(again.spans.map((s) => s.step))).toEqual(new Set([1]));
  });

  test("an empty list matches nothing: the whole book is one gap", () => {
    expect(matchWords(["a", "b"], ["a", "b", "c"], [])).toEqual({
      spans: [],
      gaps: [{ vttStart: 0, vttEnd: 2, epubStart: 0, epubEnd: 3 }],
      steps: [],
      rejected: [],
    });
  });

  test("empty texts still get a record per step", () => {
    const { spans, gaps, steps } = matchWords([], [], [SIX]);
    expect([spans, gaps]).toEqual([[], []]);
    expect(steps).toEqual([
      { step: 1, phraseLength: 6, spans: 0, wordsGained: 0, vttCoverage: 0 },
    ]);
  });

  test("a repeated step gets its own record and spans of its own", () => {
    // The phrase is not unique in the gap until step 2 has split it.
    const between = "red green blue v0 k l m n v1 red green blue";
    const book = "red green blue e0 k l m n e1 red green blue";
    const three = { phraseLength: 3 };
    const once = matchWords(words(between), words(book), [three]);
    const twice = matchWords(words(between), words(book), [three, three]);
    expect(ranges(once.spans)).toEqual([[4, 8, 4, 8]]);
    expect(twice.spans.map((s) => s.step)).toEqual([2, 1, 2]);
    expect(twice.steps.map((r) => [r.step, r.spans, r.wordsGained])).toEqual([
      [1, 1, 4],
      [2, 2, 6],
    ]);
  });

  test("a step that finds nothing leaves the result and the VTT coverage alone", () => {
    const without = matchWords(vtt, epub, [SIX]);
    const { spans, gaps, steps } = matchWords(vtt, epub, [
      SIX,
      { phraseLength: 5 },
    ]);
    expect([spans, gaps]).toEqual([without.spans, without.gaps]);
    expect(steps[1]).toEqual({
      step: 2,
      phraseLength: 5,
      spans: 0,
      wordsGained: 0,
      vttCoverage: 0.7,
    });
  });
});

describe("the gap limit", () => {
  const spansWithLimit5 = (vttGap: string, epubGap: string) =>
    matchWords(anchored(vttGap), anchored(epubGap), [
      SIX,
      { phraseLength: 3, gapLimit: 5 },
    ]).steps[1]!.spans;

  test("a gap exactly at the limit is searched, whichever side is longer", () => {
    expect(spansWithLimit5("v0 red green blue v1", "red green blue")).toBe(1);
    expect(spansWithLimit5("red green blue", "e0 red green blue e1")).toBe(1);
  });

  test("one word over the limit on either side and it is skipped", () => {
    expect(spansWithLimit5("v0 red green blue v1 v2", "red green blue")).toBe(
      0,
    );
    expect(spansWithLimit5("red green blue", "e0 red green blue e1 e2")).toBe(
      0,
    );
  });

  test("before anything is matched, the gap is the whole book", () => {
    const text = words("red green blue");
    const limit = (gapLimit: number) =>
      matchWords(text, text, [{ phraseLength: 3, gapLimit }]).spans.length;
    expect([limit(3), limit(2)]).toEqual([1, 0]);
  });
});
