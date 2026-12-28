/**
 * The full run the lab starts, one at a time. This only keeps its state, for
 * any page that asks; the work is done by @prosodio/align/runner's processes,
 * so the server keeps serving. The state is in memory: a restart stops the run
 * and forgets it.
 */
import { join } from "node:path";

import type { MatchingStep } from "@prosodio/align";
import type { BookFiles } from "@prosodio/align/runner";
import type { BookRecord } from "@prosodio/corpus";
import type { RootSet } from "./config.ts";

/** `startedAt` tells runs apart. */
export type AlignmentRun = { startedAt: string } & (
  | { status: "running"; done: number; total: number }
  | { status: "finished" }
  | { status: "failed"; error: string }
);

/** What /api/lab/alignment-run answers. */
export interface AlignmentRunStatus {
  /** Books a full run would align now. */
  books: number;
  shippedSteps: ReadonlyArray<MatchingStep>;
  /** The latest run since the server started. */
  run: AlignmentRun | null;
}

/** The library's own list, so what is measured is what the player plays. A
 * file gone since the last scan makes its book fail, by name. */
export function alignableBooks(
  { corporaDir, transcriptionsDir }: RootSet,
  books: ReadonlyArray<BookRecord>,
): Array<BookFiles> {
  return books.flatMap(({ id, basename, hasVtt, epubRelPath }) =>
    hasVtt && epubRelPath !== null
      ? [
          {
            id,
            base: basename,
            vttPath: join(transcriptionsDir, `${basename}.vtt`),
            epubPath: join(corporaDir, epubRelPath),
          },
        ]
      : [],
  );
}

/** An error's text without these folders: no path leaves the server. */
export function withoutFolders(
  text: string,
  folders: ReadonlyArray<string>,
): string {
  return folders.reduce((rest, dir) => rest.replaceAll(`${dir}/`, ""), text);
}

export interface AlignmentRuns {
  latest: () => AlignmentRun | null;
  /** Starts `work` unless a run is under way; false when one is. */
  start: (
    total: number,
    work: (onDone: (done: number) => void) => Promise<unknown>,
  ) => boolean;
}

export function createAlignmentRuns(now = () => new Date()): AlignmentRuns {
  let run: AlignmentRun | null = null;
  return {
    latest: () => run,
    start: (total, work) => {
      if (run?.status === "running") return false;
      const startedAt = now().toISOString();
      run = { startedAt, status: "running", done: 0, total };
      work((done) => {
        run = { startedAt, status: "running", done, total };
      }).then(
        () => {
          run = { startedAt, status: "finished" };
        },
        (error: unknown) => {
          run = {
            startedAt,
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          };
        },
      );
      return true;
    },
  };
}

// On globalThis, not module scope: the dev server evaluates the modules again
// after an edit, and a run under way has to stay the only one. Each start
// brings its own `work`, so that one is never stale.
const INSTANCE = Symbol.for("bookplayer.alignment-runs");
const shared = globalThis as { [INSTANCE]?: AlignmentRuns };

export function getAlignmentRuns(): AlignmentRuns {
  shared[INSTANCE] ??= createAlignmentRuns();
  return shared[INSTANCE];
}
