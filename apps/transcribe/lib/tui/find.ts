/**
 * Finding books in the Untranscribed view: search, ebook filter and sort.
 * Pure rules, no drawing (spec #86, ticket #88).
 */
import type { Book } from "./library.ts";

export type Sort = "newest" | "oldest" | "a-z" | "z-a";

/** The order `o` cycles through; the first is the default. */
export const SORTS: readonly Sort[] = ["newest", "oldest", "a-z", "z-a"];

export interface Find {
  /** Words typed after `/`. */
  search: string;
  /** Only books with a matching ebook. */
  ebookRequired: boolean;
  sort: Sort;
}

export const INITIAL_FIND: Find = {
  search: "",
  ebookRequired: true,
  sort: "newest",
};

export const nextSort = (sort: Sort): Sort =>
  SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]!;

/** Each word of the search must appear in the path, ignoring case (as
 * `do-series.sh -s` did). */
export function matchesSearch(path: string, search: string): boolean {
  const lower = path.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => lower.includes(word));
}

const ORDER: Record<Sort, (a: Book, b: Book) => number> = {
  newest: (a, b) => b.mtimeMs - a.mtimeMs,
  oldest: (a, b) => a.mtimeMs - b.mtimeMs,
  "a-z": (a, b) => a.name.localeCompare(b.name),
  "z-a": (a, b) => b.name.localeCompare(a.name),
};

/** The books shown: filtered by search and ebook, then sorted. */
export function findBooks(books: readonly Book[], find: Find): Book[] {
  return books
    .filter(
      (b) =>
        (!find.ebookRequired || b.hasEbook) &&
        matchesSearch(b.path, find.search),
    )
    .sort(ORDER[find.sort]);
}

type Key = { name: string; sequence: string };

/** `⏎` or `Esc` ends typing a search, keeping it. */
export const endsTyping = (key: Key) =>
  key.name === "return" || key.name === "escape";

/** The search after a key typed into it: `⌫` erases, a printable character
 * is added, anything else leaves it unchanged. */
export function editSearch(search: string, key: Key): string {
  if (key.name === "backspace") return search.slice(0, -1);
  const ch = key.sequence;
  const printable = ch.length === 1 && ch >= " " && ch !== "\x7f";
  return printable ? search + ch : search;
}

/** The search after pasting `text` while typing it: line breaks and other
 * control characters become spaces, so a paste never acts as keys. */
export function pasteSearch(search: string, text: string): string {
  const flat = [...text].map((c) => (c < " " || c === "\x7f" ? " " : c));
  return search + flat.join("");
}
