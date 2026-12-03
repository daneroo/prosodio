import { describe, expect, test } from "bun:test";
import type { Book } from "./library.ts";
import {
  addable,
  addAll,
  EMPTY_QUEUE,
  markOf,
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
    const q = { ...EMPTY_QUEUE, status: "running" };
    expect(toggle(q, a)).toMatchObject({ status: "running" });
    expect(remove(toggle(q, a), a.path)).toMatchObject({ status: "running" });
  });
});
