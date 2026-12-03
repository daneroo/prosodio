import { describe, expect, test } from "bun:test";
import type { Book } from "./library.ts";
import {
  addable,
  addAll,
  advance,
  EMPTY_QUEUE,
  finish,
  markOf,
  pressS,
  type Queue,
  remove,
  toggle,
} from "./queue.ts";

const book = (name: string): Book => ({
  name,
  path: `/books/${name}.m4b`,
  mtimeMs: 0,
  sizeBytes: 0,
  hasEbook: true,
});
const [a, b, c] = ["a", "b", "c"].map(book) as [Book, Book, Book];
const names = (q: Queue) => q.waiting.map((x) => x.name);

describe("transcription queue", () => {
  test("toggle queues at the end, then unqueues", () => {
    let q = toggle(toggle(EMPTY_QUEUE, a), b);
    expect(names(q)).toEqual(["a", "b"]);
    q = toggle(q, a);
    expect(names(q)).toEqual(["b"]);
    expect(EMPTY_QUEUE.waiting).toEqual([]);
  });

  test("addAll appends in order, skipping books already waiting", () => {
    const q = addAll(toggle(EMPTY_QUEUE, b), [a, b, c, a]);
    expect(names(q)).toEqual(["b", "a", "c"]);
    expect(addable(q, [a, b, c])).toEqual([]);
    expect(addable(toggle(q, c), [a, b, c])).toEqual([c]);
  });

  test("remove takes one book out; an unknown book changes nothing", () => {
    const q = addAll(EMPTY_QUEUE, [a, b, c]);
    expect(names(remove(q, b.path))).toEqual(["a", "c"]);
    expect(remove(q, "/elsewhere.m4b")).toBe(q);
  });

  test("markOf: queued while waiting, else nothing", () => {
    const q = toggle(EMPTY_QUEUE, a);
    expect(markOf(q, a.path)).toBe("queued");
    expect(markOf(q, b.path)).toBeNull();
  });

  test("changes keep the queue's other fields", () => {
    const q: Queue = { ...EMPTY_QUEUE, status: "running", done: 2 };
    expect(toggle(q, a)).toMatchObject({ status: "running", done: 2 });
    expect(remove(toggle(q, a), a.path)).toMatchObject({ status: "running" });
  });
});

/** S, then whatever the running queue does next. */
const s = (q: Queue) => {
  const [next, pressed] = pressS(q);
  return [advance(next), pressed] as const;
};
const queued = (...books: Book[]) => addAll(EMPTY_QUEUE, books);

describe("transcription queue: running", () => {
  test("stopped + S: running if a book waits, else nothing", () => {
    expect(s(EMPTY_QUEUE)).toEqual([EMPTY_QUEUE, "empty"]);
    const [q, pressed] = s(queued(a, b));
    expect(pressed).toBe("started");
    expect(q).toMatchObject({ status: "running", active: a, waiting: [b] });
  });

  test("running + S: stopping while a book is transcribed, else stopped", () => {
    const [running] = s(queued(a));
    const [q, pressed] = s(running);
    expect(pressed).toBe("stopping");
    expect(q).toMatchObject({ status: "stopping", active: a });
    const idle: Queue = { ...EMPTY_QUEUE, status: "running" };
    expect(pressS(idle)).toEqual([EMPTY_QUEUE, "stopped"]);
  });

  test("stopping + S: stop now, the book back in front", () => {
    const [running] = s(queued(a, b));
    const [stopping] = s(running);
    const [q, pressed] = s(stopping);
    expect(pressed).toBe("stopped-now");
    expect(q).toMatchObject({ status: "stopped", active: null });
    expect(names(q)).toEqual(["a", "b"]);
    // the stopped book's late ending changes nothing
    expect(finish(q, a.path, { ok: true })).toBe(q);
  });

  test("a book ends: done or failed, and the next one starts", () => {
    let [q] = s(queued(a, b, c));
    q = advance(finish(q, a.path, { ok: true }));
    expect(q).toMatchObject({ status: "running", active: b, done: 1 });
    q = advance(finish(q, b.path, { ok: false, workDir: "/work/b" }));
    expect(q).toMatchObject({ status: "running", active: c, done: 1 });
    expect(q.failed).toEqual([{ book: b, workDir: "/work/b" }]);
  });

  test("the queue stops by itself when it empties", () => {
    let [q] = s(queued(a));
    q = advance(finish(q, a.path, { ok: true }));
    expect(q).toEqual({ ...EMPTY_QUEUE, done: 1 });
  });

  test("stopping: the book ends, then the queue stops", () => {
    let [q] = s(queued(a, b));
    [q] = s(q);
    q = advance(finish(q, a.path, { ok: true }));
    expect(q).toMatchObject({ status: "stopped", active: null, done: 1 });
    expect(names(q)).toEqual(["b"]);
  });

  test("the book being transcribed is marked ▶ and cannot be queued", () => {
    const [q] = s(queued(a, b));
    expect(markOf(q, a.path)).toBe("active");
    expect(markOf(q, b.path)).toBe("queued");
    expect(toggle(q, a)).toBe(q);
    expect(addable(q, [a, b, c])).toEqual([c]);
    expect(names(addAll(q, [a, c]))).toEqual(["b", "c"]);
  });
});
