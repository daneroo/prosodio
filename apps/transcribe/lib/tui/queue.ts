/**
 * The transcription queue: the session's rules, no drawing (spec #86). Pure
 * functions over an immutable state, so the screen holds it in one React
 * state; starting and aborting runs live beside it, in the queue's run hook.
 */

import type { Book } from "./library.ts";

/** Stopped: nothing starts. Running: books start one after another.
 * Stopping: the book being transcribed finishes, then the queue stops. */
export type Status = "stopped" | "running" | "stopping";

/** A book that failed this session, with its kept transcription work ("" when
 * the failure left none known, null once cleaning deleted it). */
export interface Failure {
  book: Book;
  workDir: string | null;
}

export interface Queue {
  /** Books waiting to be transcribed, in order. */
  readonly waiting: readonly Book[];
  readonly status: Status;
  /** The book being transcribed. */
  readonly active: Book | null;
  /** Books transcribed this session. */
  readonly done: number;
  /** Books that failed this session, one per book, latest failure last. */
  readonly failed: readonly Failure[];
}

export const EMPTY_QUEUE: Queue = {
  waiting: [],
  status: "stopped",
  active: null,
  done: 0,
  failed: [],
};

export const isQueued = (q: Queue, path: string) =>
  q.waiting.some((b) => b.path === path);

export const isActive = (q: Queue, path: string) => q.active?.path === path;

/** Queue the book at the end, or unqueue it if it waits. The book being
 * transcribed is neither. */
export function toggle(q: Queue, book: Book): Queue {
  if (isActive(q, book.path)) return q;
  return isQueued(q, book.path) ? remove(q, book.path) : addAll(q, [book]);
}

/** Of `books`, those adding all would add: the ones not waiting or being
 * transcribed. */
export const addable = (q: Queue, books: readonly Book[]): Book[] =>
  books.filter((b) => !isQueued(q, b.path) && !isActive(q, b.path));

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

/** What `S` did, so the screen can say so. */
export type Pressed =
  | "empty"
  | "started"
  | "stopping"
  | "stopped"
  | "stopped-now";

/**
 * `S`:
 * - stopped: running if a book waits, else nothing ("empty");
 * - running: stopping if a book is being transcribed, else stopped;
 * - stopping: stop now; the book being transcribed returns to the front.
 */
export function pressS(q: Queue): [Queue, Pressed] {
  switch (q.status) {
    case "stopped":
      return q.waiting.length
        ? [{ ...q, status: "running" }, "started"]
        : [q, "empty"];
    case "running":
      return q.active
        ? [{ ...q, status: "stopping" }, "stopping"]
        : [{ ...q, status: "stopped" }, "stopped"];
    case "stopping":
      return [
        {
          ...q,
          status: "stopped",
          active: null,
          waiting: q.active ? [q.active, ...q.waiting] : q.waiting,
        },
        "stopped-now",
      ];
  }
}

/** Running and idle: take the next waiting book, or stop when none waits. */
export function advance(q: Queue): Queue {
  if (q.status !== "running" || q.active) return q;
  const [next, ...rest] = q.waiting;
  return next
    ? { ...q, active: next, waiting: rest }
    : { ...q, status: "stopped" };
}

/** How a book's run ended. */
export type Ending = { ok: true } | { ok: false; workDir: string };

/** The book being transcribed ended: done or failed; stopping becomes
 * stopped. A book that fails again keeps one Failure, moved last with the
 * new run's work. A book no longer being transcribed (stopped now) changes
 * nothing. */
export function finish(q: Queue, path: string, ending: Ending): Queue {
  if (!isActive(q, path)) return q;
  return {
    ...q,
    active: null,
    status: q.status === "stopping" ? "stopped" : q.status,
    done: ending.ok ? q.done + 1 : q.done,
    failed: ending.ok
      ? q.failed
      : [
          ...q.failed.filter((f) => f.book.path !== path),
          { book: q.active!, workDir: ending.workDir },
        ],
  };
}

export const hasFailed = (q: Queue, path: string) =>
  q.failed.some((f) => f.book.path === path);

/** A book's states in the queue, as lists mark them (▶ • ✗). */
export type Mark = "active" | "queued" | "failed";

/** The book's marks, in the order lists prefer them: being transcribed,
 * queued, failed. A failed book queued again is both queued and failed. */
export function marksOf(q: Queue, path: string): Mark[] {
  const marks: Mark[] = [];
  if (isActive(q, path)) marks.push("active");
  if (isQueued(q, path)) marks.push("queued");
  if (hasFailed(q, path)) marks.push("failed");
  return marks;
}

/** Cleaning deleted the transcription work: failures no longer keep any. */
export const workCleaned = (q: Queue): Queue =>
  q.failed.length
    ? { ...q, failed: q.failed.map((f) => ({ ...f, workDir: null })) }
    : q;
