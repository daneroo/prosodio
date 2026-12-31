/**
 * Library index types. All paths are relative to the active root's dirs and
 * stay server-side; clients only ever see ids and derived asset URLs.
 *
 * Corpus-truth types (Fingerprint, BookSeries, BookMetadata, MatchClass,
 * BookRecord, ScanFindingCode, ScanFinding) moved to @prosodio/corpus
 * (validate-bootstrap S1) — importers should pull those directly from the
 * package, not through here. BookCache and LibraryIndex stay app-side:
 * cache/serving concerns, not corpus truth.
 */

import type { BookRecord, ScanFinding } from "@prosodio/corpus";

import type { RootName } from "./config.ts";

export interface LibraryIndex {
  rootName: RootName;
  books: Array<BookRecord>;
  findings: Array<ScanFinding>;
  scannedAt: string;
  scanDurationMs: number;
}

/**
 * Raised whenever a saved index must not be served again: it is then rebuilt
 * by a full scan, which reads every audiobook's metadata again.
 *
 * - v2: typed findings, graded match quality
 * - v3: title and author from tags, not the basename
 * - v4: series, narrator and source, the metadata-basename-fallback finding
 * - v5: findings carry severity
 * - v6: of several EPUBs, the one named like the audiobook (#116)
 */
export const BOOK_CACHE_VERSION = 6;

export interface BookCache {
  version: typeof BOOK_CACHE_VERSION;
  rootName: RootName;
  scannedAt: string;
  books: Array<BookRecord>;
  findings: Array<ScanFinding>;
}
