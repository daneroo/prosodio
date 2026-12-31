import { expect, test } from "bun:test";

import { worse } from "./private-regressions";
import type { BookResult } from "./private-regressions";

const book = (over: Partial<BookResult> = {}): BookResult => ({
  id: "a",
  name: "A",
  matched: { tokens: 1000, failed: 0 },
  all: { tokens: 2000, failed: 0 },
  ...over,
});

test("the same result is not worse, even with known failures", () => {
  const known = book({ matched: { tokens: 1000, failed: 4 } });
  expect(worse(known, known)).toEqual([]);
});

test("fewer failures is not worse", () => {
  const was = book({ all: { tokens: 2000, failed: 2000 } });
  expect(worse(was, book())).toEqual([]);
});

test("one more failure is worse", () => {
  const was = book({ matched: { tokens: 1000, failed: 4 } });
  const is = book({ matched: { tokens: 1000, failed: 5 } });
  expect(worse(was, is)).toEqual(["5 of 1000 matched words fail, was 4"]);
});

test("losing words is worse, even when none of the rest fail", () => {
  const few = book({ all: { tokens: 1000, failed: 0 } });
  expect(worse(book(), few)).toEqual(["1000 all words, was 2000"]);
  const nearly = book({ all: { tokens: 1990, failed: 0 } });
  expect(worse(book(), nearly)).toEqual([]);
});

test("a book that errors is worse", () => {
  expect(worse(book(), book({ error: "boom" }))).toEqual(["boom"]);
});

test("a new book has to be clean", () => {
  expect(worse(undefined, book())).toEqual([]);
  const bad = book({ all: { tokens: 2000, failed: 1 } });
  expect(worse(undefined, bad)).toHaveLength(1);
  const empty = book({ matched: { tokens: 0, failed: 0 } });
  expect(worse(undefined, empty)).toEqual(["no matched words at all"]);
});
