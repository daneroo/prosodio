/**
 * Server functions: the loaders' data surface. Rows are lean — ids, display
 * fields, capability flags — never filesystem paths.
 */

import { statSync } from "node:fs";

import { readAudioChapters } from "@prosodio/corpus";
import type {
  AudioChapterStart,
  BookRecord,
  MatchClass,
} from "@prosodio/corpus";
import { createServerFn } from "@tanstack/react-start";

import { getConfig } from "#/lib/config";
import type { BookplayerConfig } from "#/lib/config";
import { getLibrary } from "#/lib/library";
import { assetPath, BOOK_ID_RE } from "#/lib/media";
import { loadTranscript } from "#/lib/transcript";

export interface BookRow {
  id: string;
  title: string;
  author: string | null;
  durationSec: number | null;
  sizeBytes: number;
  hasEpub: boolean;
  hasVtt: boolean;
}

export function toRow(book: BookRecord): BookRow {
  return {
    id: book.id,
    title: book.metadata.title,
    author: book.metadata.author,
    durationSec: book.metadata.durationSec,
    sizeBytes: book.metadata.sizeBytes,
    hasEpub: book.epubRelPath !== null,
    hasVtt: book.hasVtt,
  };
}

/** Lean lab row (plan lab-routes-refined S2): relDir is fine to expose here
 *  — /lab is dev-only and this still stays clear of absolute paths. */
export interface ScanReportBookRow {
  id: string;
  title: string;
  author: string | null;
  narrator: string | null;
  series: Array<{ name: string; position: number | null }>;
  relDir: string;
  basename: string;
  hasEpub: boolean;
  hasVtt: boolean;
  epubMatch: MatchClass;
  vttMatch: MatchClass;
  sizeBytes: number;
  durationSec: number | null;
  codec: string | null;
  bitrateKbps: number | null;
  /** statSync'd on the resolved epub path; null with no epub or a stat
   *  failure — never throws (S3). */
  epubSizeBytes: number | null;
}

function epubSizeBytes(
  config: BookplayerConfig,
  book: BookRecord,
): number | null {
  const path = assetPath(config, book, "epub");
  if (!path) return null;
  try {
    return statSync(path).size;
  } catch {
    return null;
  }
}

function toScanReportRow(
  book: BookRecord,
  config: BookplayerConfig,
): ScanReportBookRow {
  return {
    id: book.id,
    title: book.metadata.title,
    author: book.metadata.author,
    narrator: book.metadata.narrator,
    series: book.metadata.series,
    relDir: book.relDir,
    basename: book.basename,
    hasEpub: book.epubRelPath !== null,
    hasVtt: book.hasVtt,
    epubMatch: book.epubMatch,
    vttMatch: book.vttMatch,
    sizeBytes: book.metadata.sizeBytes,
    durationSec: book.metadata.durationSec,
    codec: book.metadata.codec,
    bitrateKbps: book.metadata.bitrateKbps,
    epubSizeBytes: epubSizeBytes(config, book),
  };
}

function validBookId(bookId: string): string {
  if (typeof bookId !== "string" || !BOOK_ID_RE.test(bookId)) {
    throw new Error("Invalid book id.");
  }
  return bookId;
}

const library = () => getLibrary(getConfig());

export const fetchLibrary = createServerFn({ method: "GET" }).handler(() => {
  const lib = library();
  const index = lib.getIndex();
  return {
    rootName: index.rootName,
    books: index.books.map(toRow),
    scannedAt: index.scannedAt,
    scanDurationMs: index.scanDurationMs,
    findingCount: index.findings.length,
  };
});

/** Lab-only: the Corpora tab's data source (findings + graded match
 *  quality, plan lab-routes-refined S2). Not consumed by the home page. */
export const fetchScanReport = createServerFn({ method: "GET" }).handler(() => {
  const config = getConfig();
  const index = library().getIndex();
  return {
    rootName: index.rootName,
    scannedAt: index.scannedAt,
    findings: index.findings,
    books: index.books.map((book) => toScanReportRow(book, config)),
  };
});

export const fetchBook = createServerFn({ method: "GET" })
  .validator(validBookId)
  .handler(({ data: bookId }) => toRow(findBook(bookId)));

export const fetchTranscript = createServerFn({ method: "GET" })
  .validator(validBookId)
  .handler(({ data: bookId }) => ({
    cues: loadTranscript(getConfig(), findBook(bookId)),
  }));

/** Read from the audiobook on each call, for the open book only. */
export const fetchAudioChapters = createServerFn({ method: "GET" })
  .validator(validBookId)
  .handler(async ({ data: bookId }): Promise<Array<AudioChapterStart>> => {
    const path = assetPath(getConfig(), findBook(bookId), "audio");
    return path ? readAudioChapters(path) : [];
  });

function findBook(bookId: string): BookRecord {
  library().getIndex();
  const book = library().getBook(bookId);
  if (!book) throw new Error("Book not found.");
  return book;
}

export const triggerRescan = createServerFn({ method: "POST" }).handler(() => {
  const lib = library();
  const started = lib.refresh();
  const index = lib.getIndex();
  return {
    started,
    bookCount: index.books.length,
    scannedAt: index.scannedAt,
    scanDurationMs: index.scanDurationMs,
  };
});
