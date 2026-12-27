/**
 * The last few alignments the player used, in memory. A book is looked up by
 * its id and the dates of its transcript and EPUB; the least recently used
 * one is dropped first. Nothing is written to disk.
 *
 * A code change has to empty it, so an instance belongs in module scope (see
 * server/handlers/alignment.ts), never on globalThis like the library: the dev
 * server evaluates the modules again after an edit, but keeps its globals.
 */
import { statSync } from "node:fs";

import { formatBytes } from "#/components/lab/format";
import type { AlignmentBytes, AlignmentSource } from "./alignment-bytes.ts";

export type ReadAlignment = (
  source: AlignmentSource,
) => Promise<AlignmentBytes>;

export function createAlignmentMemory(options: {
  /** How many books to hold; 0 remembers nothing. */
  size: number;
  compute: ReadAlignment;
  log?: (line: string) => void;
}): ReadAlignment {
  const { size, compute, log = console.log } = options;
  // Least recently used first: a Map keeps insertion order.
  const held = new Map<string, { dates: string; alignment: AlignmentBytes }>();
  const computing = new Map<string, Promise<AlignmentBytes>>();

  return async (source) => {
    const dates = fileDates(source);
    const remembered = held.get(source.bookId);
    if (remembered?.dates === dates) {
      hold(source.bookId, dates, remembered.alignment);
      logUse(source, "remembered", remembered.alignment);
      return remembered.alignment;
    }

    const key = `${source.bookId} ${dates}`;
    const underway = computing.get(key);
    if (underway) {
      const alignment = await underway;
      logUse(source, "computed (shared)", alignment);
      return alignment;
    }

    const started = performance.now();
    const promise = compute(source);
    computing.set(key, promise);
    try {
      const alignment = await promise;
      const elapsedMs = Math.round(performance.now() - started);
      hold(source.bookId, dates, alignment);
      logUse(source, `computed in ${elapsedMs}ms`, alignment);
      return alignment;
    } finally {
      computing.delete(key);
    }
  };

  function hold(
    bookId: string,
    dates: string,
    alignment: AlignmentBytes,
  ): void {
    held.delete(bookId);
    held.set(bookId, { dates, alignment });
    for (const oldest of held.keys()) {
      if (held.size <= size) break;
      held.delete(oldest);
    }
  }

  function logUse(
    source: AlignmentSource,
    how: string,
    alignment: AlignmentBytes,
  ): void {
    let total = 0;
    for (const entry of held.values()) total += entry.alignment.gzip.byteLength;
    log(
      `[alignment] ${source.base}: ${how}, ${formatBytes(alignment.gzip.byteLength)}; ` +
        `${held.size} held, ${formatBytes(total)}`,
    );
  }
}

function fileDates({ vttPath, epubPath }: AlignmentSource): string {
  return `${statSync(vttPath).mtimeMs} ${statSync(epubPath).mtimeMs}`;
}
