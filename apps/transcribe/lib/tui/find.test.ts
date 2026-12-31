import { describe, expect, test } from "bun:test";

import {
  editSearch,
  endsTyping,
  findBooks,
  findTranscribed,
  INITIAL_FILTER,
  INITIAL_SORT,
  matchesSearch,
  nextSort,
  SORTS,
} from "./find.ts";
import type { Book, TranscribedBook } from "./library.ts";

const book = (path: string, mtimeMs: number, hasEbook = true): Book => ({
  name: path
    .split("/")
    .pop()!
    .replace(/\.m4b$/, ""),
  path,
  mtimeMs,
  sizeBytes: 0,
  hasEbook,
});

const BOOKS = [
  book("/lib/Banks/Iain M. Banks - Culture 08 - Matter.m4b", 2),
  book("/lib/Reynolds/Alastair Reynolds - Chasm City.m4b", 3),
  book("/lib/Culture/Zed - Anthology.m4b", 1, false),
];
const names = (bs: Book[]) => bs.map((b) => b.name);

describe("matchesSearch", () => {
  test.each([
    ["", true],
    ["culture", true],
    ["CULTURE matter", true],
    ["  banks   08 ", true],
    ["culture chasm", false],
    // folders count: the path is searched, not only the name
    ["lib/banks", true],
  ])("%p → %p", (search, expected) => {
    expect(
      matchesSearch(
        "/lib/Banks/Iain M. Banks - Culture 08 - Matter.m4b",
        search,
      ),
    ).toBe(expected);
  });
});

describe("findBooks", () => {
  test("ebook required by default, newest first", () => {
    expect(names(findBooks(BOOKS, INITIAL_FILTER, INITIAL_SORT))).toEqual([
      "Alastair Reynolds - Chasm City",
      "Iain M. Banks - Culture 08 - Matter",
    ]);
  });

  test("ebook any shows every book", () => {
    const all = findBooks(
      BOOKS,
      { ...INITIAL_FILTER, ebookRequired: false },
      INITIAL_SORT,
    );
    expect(all).toHaveLength(3);
  });

  test("a search word may match a folder", () => {
    const filter = { ebookRequired: false, search: "culture" };
    expect(names(findBooks(BOOKS, filter, INITIAL_SORT))).toEqual([
      "Iain M. Banks - Culture 08 - Matter",
      "Zed - Anthology",
    ]);
  });

  test.each([
    ["newest", ["Alastair", "Iain", "Zed"]],
    ["oldest", ["Zed", "Iain", "Alastair"]],
    ["a-z", ["Alastair", "Iain", "Zed"]],
    ["z-a", ["Zed", "Iain", "Alastair"]],
  ] as const)("sort %p", (sort, firstWords) => {
    const found = findBooks(
      BOOKS,
      { ...INITIAL_FILTER, ebookRequired: false },
      sort,
    );
    expect(found.map((b) => b.name.split(" ")[0])).toEqual([...firstWords]);
  });

  test("does not reorder its input", () => {
    const input = [...BOOKS];
    findBooks(input, INITIAL_FILTER, "a-z");
    expect(input).toEqual(BOOKS);
  });
});

describe("findTranscribed", () => {
  const transcribed = (
    b: Book,
    generatedMs: number | null,
  ): TranscribedBook => ({
    ...b,
    transcript: { generatedMs, audioSec: null, elapsedSec: null },
  });
  // Transcript dates differ from the audiobooks' modification times.
  const TRANSCRIBED = [
    transcribed(BOOKS[0]!, 30),
    transcribed(BOOKS[1]!, null),
    transcribed(BOOKS[2]!, 40),
  ];

  test("newest transcript first, unknown dates last, ebook required", () => {
    expect(names(findTranscribed(TRANSCRIBED, INITIAL_FILTER))).toEqual([
      "Iain M. Banks - Culture 08 - Matter",
      "Alastair Reynolds - Chasm City",
    ]);
    const any = { ...INITIAL_FILTER, ebookRequired: false };
    expect(names(findTranscribed(TRANSCRIBED, any))).toEqual([
      "Zed - Anthology",
      "Iain M. Banks - Culture 08 - Matter",
      "Alastair Reynolds - Chasm City",
    ]);
  });

  test("searches as Untranscribed does, without reordering its input", () => {
    const input = [...TRANSCRIBED];
    const filter = { ebookRequired: false, search: "culture" };
    expect(names(findTranscribed(input, filter))).toEqual([
      "Zed - Anthology",
      "Iain M. Banks - Culture 08 - Matter",
    ]);
    expect(input).toEqual(TRANSCRIBED);
  });
});

test("o cycles newest, oldest, a-z, z-a, then newest again", () => {
  const seen = [INITIAL_SORT];
  for (let i = 0; i < SORTS.length; i++) seen.push(nextSort(seen.at(-1)!));
  expect(seen).toEqual(["newest", "oldest", "a-z", "z-a", "newest"]);
});

describe("typing a search", () => {
  const key = (name: string, sequence = "") => ({ name, sequence });
  test("printable characters are added, including space", () => {
    expect(editSearch("cul", key("t", "t"))).toBe("cult");
    expect(editSearch("a", key("space", " "))).toBe("a ");
  });
  test("⌫ erases one character", () => {
    expect(editSearch("cul", key("backspace", "\x7f"))).toBe("cu");
    expect(editSearch("", key("backspace", "\x7f"))).toBe("");
  });
  test("other keys leave the search unchanged", () => {
    expect(editSearch("cul", key("up", "\x1b[A"))).toBe("cul");
    expect(editSearch("cul", key("tab", "\t"))).toBe("cul");
  });
  test("⏎ and Esc end typing; other keys do not", () => {
    expect(endsTyping(key("return", "\r"))).toBe(true);
    expect(endsTyping(key("escape", "\x1b"))).toBe(true);
    expect(endsTyping(key("backspace", "\x7f"))).toBe(false);
    expect(endsTyping(key("q", "q"))).toBe(false);
  });
});
