/**
 * Finding books: the search and ebook filter each finding view keeps, the
 * Untranscribed sort, and the Transcribed order. Pure rules, no drawing
 * (specs #86, #95).
 */

import type { Book, TranscribedBook } from "./library.ts";

export type Sort = "newest" | "oldest" | "a-z" | "z-a";

/** The order `o` cycles through; the first is the default. */
export const SORTS: readonly Sort[] = ["newest", "oldest", "a-z", "z-a"];

/** What a view's list is narrowed to; each finding view keeps its own. */
export interface Filter {
  /** Words typed after `/`. */
  search: string;
  /** Only books with a matching ebook. */
  ebookRequired: boolean;
}

export const INITIAL_FILTER: Filter = { search: "", ebookRequired: true };

/** The Untranscribed sort's default. */
export const INITIAL_SORT: Sort = SORTS[0]!;

export const nextSort = (sort: Sort): Sort =>
  SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length]!;

/** Each word of the search must appear in the path, ignoring case. */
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

/** The books passing the filter: search and ebook, in their order. */
export const filterBooks = <B extends Book>(
  books: readonly B[],
  filter: Filter,
): B[] =>
  books.filter(
    (b) =>
      (!filter.ebookRequired || b.hasEbook) &&
      matchesSearch(b.path, filter.search),
  );

/** The Untranscribed books shown: filtered, then sorted. */
export const findBooks = (
  books: readonly Book[],
  filter: Filter,
  sort: Sort,
): Book[] => filterBooks(books, filter).sort(ORDER[sort]);

/** The Transcribed books shown: filtered, newest transcript first, unknown
 * dates last. */
export const findTranscribed = (
  books: readonly TranscribedBook[],
  filter: Filter,
): TranscribedBook[] =>
  filterBooks(books, filter).sort(
    (a, b) =>
      (b.transcript.generatedMs ?? -Infinity) -
        (a.transcript.generatedMs ?? -Infinity) || 0,
  );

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
  const flat = Array.from(text, (c) => (c < " " || c === "\x7f" ? " " : c));
  return search + flat.join("");
}
