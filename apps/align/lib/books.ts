import { existsSync } from "node:fs";
import { join } from "node:path";

import type { RootSet } from "@prosodio/config";
import {
  alignableBooks,
  scanRoot,
  type AlignableBooks,
  type ScanFindingCode,
} from "@prosodio/corpus";

/**
 * The books the CLI can align, and the ones it can't with the reason. Which
 * they are is decided by @prosodio/corpus, for the player and the lab too.
 */

/** `base` names the transcript, or the folder the scan left out. */
export type Exclusion =
  | { kind: "no-m4b"; base: string }
  | { kind: "no-epub"; base: string; m4b: string }
  | { kind: ScanFindingCode; base: string; detail: string };

export interface RootBooks extends AlignableBooks {
  root: RootSet;
  /** false when either directory is missing (private corpus not mounted). */
  available: boolean;
  /** How many books could be aligned without the search. */
  total: number;
  /** Whatever the search. */
  exclusions: Exclusion[];
}

export function listBooks(root: RootSet, search = ""): RootBooks {
  if (!existsSync(root.transcriptionsDir) || !existsSync(root.corporaDir)) {
    return {
      root,
      available: false,
      books: [],
      unreadableFolders: 0,
      total: 0,
      exclusions: [],
    };
  }
  const scan = scanRoot(root);
  const found = scan.books.filter((book) => matches(book.m4bRelPath, search));

  const exclusions: Exclusion[] = [];
  for (const { hasVtt, epubRelPath, basename, m4bRelPath } of scan.books) {
    if (!hasVtt || epubRelPath !== null) continue;
    const m4b = join(root.corporaDir, m4bRelPath);
    exclusions.push({ kind: "no-epub", base: basename, m4b });
  }
  for (const base of scan.transcriptsWithoutAudiobook) {
    exclusions.push({ kind: "no-m4b", base });
  }
  // The scan's failures are the folders it left out of the library.
  for (const { severity, code, relDir, detail } of scan.findings) {
    if (severity !== "failure") continue;
    exclusions.push({ kind: code, base: relDir, detail });
  }
  return {
    root,
    available: true,
    ...alignableBooks(root, { ...scan, books: found }),
    total: alignableBooks(root, scan).books.length,
    exclusions,
  };
}

/** Every word must occur in the path, whatever the case. */
function matches(relPath: string, search: string): boolean {
  const path = relPath.toLowerCase();
  const words = search.toLowerCase().split(/\s+/);
  return words.every((word) => path.includes(word));
}
