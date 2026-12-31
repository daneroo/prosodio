import { expect, test } from "bun:test";

import { excerpt, type WordsInText } from "./excerpt.ts";

/** Two cues, cut into words at the letters. */
const texts = ["Down, down.", "Would it never end?"];
const cut = texts.flatMap((text, source) =>
  [...text.matchAll(/\w+/g)].map(({ index, 0: word }) => ({
    source,
    text,
    start: index,
    end: index + word.length,
  })),
);
const words: WordsInText = {
  length: cut.length,
  at: (word) => cut[word]!,
};

test("words are as they were written, with some around them", () => {
  expect(excerpt(words, 1, 3, 1)).toEqual({
    before: "Down, ",
    matched: "down. Would",
    after: " it",
  });
});

test("there may be nothing around", () => {
  expect(excerpt(words, 0, cut.length, 5)).toEqual({
    before: "",
    matched: "Down, down. Would it never end",
    after: "",
  });
});

test("a place without words keeps its punctuation once", () => {
  const { before, matched, after } = excerpt(words, 1, 1, 2);
  expect([before, matched, after]).toEqual(["Down, ", "", "down. Would"]);
});
