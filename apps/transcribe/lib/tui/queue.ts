/**
 * The transcription queue: the session's rules, no drawing (spec #86). Pure
 * functions over an immutable state, so the screen holds it in one React
 * state. Each change spreads the state, so the fields still to come (status
 * and the book being transcribed, #90; failed books, #91) pass through.
 */
import type { Book } from "./library.ts";

export interface Queue {
  /** Books waiting to be transcribed, in order. */
  readonly waiting: readonly Book[];
}

export const EMPTY_QUEUE: Queue = { waiting: [] };

export const isQueued = (q: Queue, path: string) =>
  q.waiting.some((b) => b.path === path);

/** Queue the book at the end, or unqueue it if it waits. */
export function toggle(q: Queue, book: Book): Queue {
  return isQueued(q, book.path) ? remove(q, book.path) : addAll(q, [book]);
}

/** Of `books`, those adding all would add: the ones not waiting yet. */
export const addable = (q: Queue, books: readonly Book[]): Book[] =>
  books.filter((b) => !isQueued(q, b.path));

/** Queue `books` at the end, in order, skipping those already waiting. */
export function addAll(q: Queue, books: readonly Book[]): Queue {
  const add = addable(q, books).filter(
    (b, i, all) => all.findIndex((x) => x.path === b.path) === i,
  );
  return add.length ? { ...q, waiting: [...q.waiting, ...add] } : q;
}

/** Take a waiting book out of the queue. */
export function remove(q: Queue, path: string): Queue {
  return isQueued(q, path)
    ? { ...q, waiting: q.waiting.filter((b) => b.path !== path) }
    : q;
}

/** A book's state in the queue, as lists mark it. The book being
 * transcribed (#90) and failed books (#91) join "queued". */
export type Mark = "queued";

export const markOf = (q: Queue, path: string): Mark | null =>
  isQueued(q, path) ? "queued" : null;
