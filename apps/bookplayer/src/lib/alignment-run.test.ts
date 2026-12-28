import { describe, expect, test } from "bun:test";

import { wasInterrupted } from "./alignment-run-client.ts";
import {
  alignableBooks,
  createAlignmentRuns,
  withoutFolders,
} from "./alignment-run.ts";
import type { BookRecord } from "@prosodio/corpus";

const noon = "2026-12-27T12:00:00.000Z";
const runsAtNoon = () => createAlignmentRuns(() => new Date(noon));

describe("alignment runs", () => {
  test("a run tells how far it is, then that it is finished", async () => {
    const runs = runsAtNoon();
    expect(runs.latest()).toBeNull();

    const { promise, resolve } = Promise.withResolvers<void>();
    let report = (_done: number) => {};
    const started = runs.start(3, (onDone) => {
      report = onDone;
      return promise;
    });
    expect(started).toBe(true);
    const running = { startedAt: noon, status: "running", total: 3 } as const;
    expect(runs.latest()).toEqual({ ...running, done: 0 });
    report(2);
    expect(runs.latest()).toEqual({ ...running, done: 2 });

    resolve();
    await promise;
    expect(runs.latest()).toEqual({ startedAt: noon, status: "finished" });
  });

  test("a second one can't start during a run, but can after it", async () => {
    const runs = runsAtNoon();
    const { promise, resolve } = Promise.withResolvers<void>();
    let worked = 0;
    const work = () => {
      worked += 1;
      return promise;
    };
    expect(runs.start(1, work)).toBe(true);
    expect(runs.start(1, work)).toBe(false);
    expect(worked).toBe(1);

    resolve();
    await promise;
    expect(runs.start(1, work)).toBe(true);
    expect(worked).toBe(2);
  });

  test("a failed run says why, and another can start", async () => {
    const runs = runsAtNoon();
    runs.start(1, () => Promise.reject(new Error("1 of 1 books failed")));
    await Promise.resolve();
    expect(runs.latest()).toEqual({
      startedAt: noon,
      status: "failed",
      error: "1 of 1 books failed",
    });
    expect(runs.start(1, () => Promise.resolve())).toBe(true);
  });
});

describe("a run seen under way, once it isn't any more", () => {
  const before = "2026-12-27T11:00:00.000Z";
  const after = "2026-12-27T13:00:00.000Z";
  const finished = (startedAt: string) =>
    ({ startedAt, status: "finished" }) as const;

  test("stopped with the server if the server knows of no run since", () => {
    expect(wasInterrupted(noon, null, before)).toBe(true);
    expect(wasInterrupted(noon, null, undefined)).toBe(true);
  });

  test("ended normally if the server still knows it, or a later one", () => {
    expect(wasInterrupted(noon, finished(noon), before)).toBe(false);
    expect(wasInterrupted(noon, finished(after), before)).toBe(false);
  });

  test("no longer matters once there are later results", () => {
    expect(wasInterrupted(noon, null, after)).toBe(false);
  });
});

test("a run takes the books that have both a transcript and an EPUB", () => {
  const root = {
    name: "fixtures",
    corporaDir: "/books",
    transcriptionsDir: "/vtt",
  } as const;
  const book = (
    basename: string,
    hasVtt: boolean,
    epubRelPath: string | null,
  ) => ({ id: `id-${basename}`, basename, hasVtt, epubRelPath }) as BookRecord;
  const books = [
    book("A", true, "A/other.epub"),
    book("B", false, "B/B.epub"),
    book("C", true, null),
  ];
  expect(alignableBooks(root, books)).toEqual([
    {
      id: "id-A",
      base: "A",
      vttPath: "/vtt/A.vtt",
      epubPath: "/books/A/other.epub",
    },
  ]);
});

test("an error for the page names the file, not its folder", () => {
  const error = "A: no such file, open '/vol/vtt/A.vtt'";
  expect(withoutFolders(error, ["/books", "/vol/vtt"])).toBe(
    "A: no such file, open 'A.vtt'",
  );
});
