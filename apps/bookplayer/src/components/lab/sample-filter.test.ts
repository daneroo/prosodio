import { describe, expect, test } from "bun:test";

import type { JudgedMatch, Verdict } from "@prosodio/align/draw";

import {
  causesIn,
  causesOf,
  filterMatches,
  judgesDisagree,
  neighbors,
  numbered,
  parseSampleSearch,
  standingOf,
  standings,
} from "./sample-filter.ts";

const right: Verdict = { verdict: "right" };
const unsure: Verdict = { verdict: "right", doubt: "a short phrase" };
const wrong = (cause: string): Verdict => ({ verdict: "wrong", cause });

function match(
  verdicts: Record<string, Verdict>,
  ruling?: Verdict,
): JudgedMatch {
  const text = { before: "", matched: "red fox", after: "" };
  return {
    id: "b-1-3-1",
    bookId: "b",
    base: "Book",
    timeSec: 1,
    gap: { vttWords: 4, epubWords: 4 },
    vtt: text,
    epub: text,
    verdicts,
    ...(ruling && { ruling }),
  };
}

const none = match({});
const one = match({ opus: wrong("names") });
const agreed = match({ astra: right, opus: right });
const bothWrong = match({ astra: wrong("names"), opus: wrong("numbers") });
const doubted = match({ astra: right, opus: unsure });
const split = match({ astra: right, opus: wrong("names") });
const ruledRight = match({ astra: right, opus: wrong("names") }, right);
const ruledWrong = match({ astra: right, opus: unsure }, wrong("numbers"));
const all = [
  none,
  one,
  agreed,
  bothWrong,
  doubted,
  split,
  ruledRight,
  ruledWrong,
];

describe("where the judging stands", () => {
  test.each([
    ["no judge has answered", none, "no verdict"],
    ["one judge has, whatever they say", one, "one verdict"],
    ["both say right", agreed, "right"],
    ["both say wrong, for different causes", bothWrong, "wrong"],
    ["both say the same, one with a doubt", doubted, "to rule"],
    ["they disagree", split, "to rule"],
    ["they disagreed and Daniel ruled", ruledRight, "right"],
    ["one doubted and Daniel ruled", ruledWrong, "wrong"],
    ["Daniel ruled before any judge", match({}, right), "right"],
  ] as const)("%s", (_, given, standing) => {
    expect(standingOf(given)).toBe(standing);
  });

  test("judges still disagree after the ruling", () => {
    expect(all.filter(judgesDisagree)).toEqual([split, ruledRight]);
  });

  test("the ruling's cause replaces the judges'", () => {
    expect(causesOf(bothWrong)).toEqual(["names", "numbers"]);
    expect(causesOf(ruledRight)).toEqual([]);
    expect(causesOf(ruledWrong)).toEqual(["numbers"]);
    expect(causesIn(all)).toEqual(["names", "numbers"]);
  });
});

describe("filters", () => {
  test("the standings add up to all, with any other filter on", () => {
    for (const others of [
      {},
      { disagree: true },
      { cause: "names" },
      { disagree: true, cause: "names" },
    ] as const) {
      const parts = standings.flatMap((standing) =>
        filterMatches(all, { ...others, standing }),
      );
      const whole = filterMatches(all, others);
      expect(parts).toHaveLength(whole.length);
      expect(new Set(parts)).toEqual(new Set(whole));
    }
  });

  test("without a filter, every match is there once, in the draw's order", () => {
    expect(filterMatches(all, {})).toEqual(all);
  });

  test("several filters all have to hold", () => {
    expect(filterMatches(all, { disagree: true, standing: "to rule" })).toEqual(
      [split],
    );
    expect(filterMatches(all, { cause: "numbers" })).toEqual([
      bothWrong,
      ruledWrong,
    ]);
  });
});

describe("going to the next match", () => {
  const filtered = numbered(all).filter(({ number }) =>
    [2, 5, 6].includes(number),
  );

  test.each([
    ["the first", 2, { previous: undefined, next: 5 }],
    ["one between", 5, { previous: 2, next: 6 }],
    ["the last", 6, { previous: 5, next: undefined }],
    ["one the filter leaves out", 4, { previous: 2, next: 5 }],
  ])("from %s", (_, number, expected) => {
    expect(neighbors(filtered, number)).toEqual(expected);
  });

  test("with nothing in the filter", () => {
    expect(neighbors([], 3)).toEqual({ previous: undefined, next: undefined });
  });
});

describe("the address", () => {
  test("keeps the draw, the match and the filters", () => {
    const search = {
      draw: "private-step-3-seed-1",
      match: 17,
      standing: "to rule",
      disagree: true,
      cause: "names",
    } as const;
    expect(parseSampleSearch(search)).toEqual(search);
  });

  test.each([
    { match: 0 },
    { match: 1.5 },
    { match: "3" },
    { standing: "maybe" },
    { disagree: "yes" },
    { cause: "" },
    { draw: 3 },
    { other: 1 },
  ])("leaves out %p", (raw) => {
    expect(parseSampleSearch(raw)).toEqual({});
  });
});
