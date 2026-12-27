import { existsSync } from "node:fs";
import { join } from "node:path";
import type { RootName, RootSet } from "@prosodio/config";
import { scanRoot, type ScanFindingCode } from "@prosodio/corpus";

/**
 * The books the CLI can align, and the ones it can't with the reason. Which
 * transcript, audiobook and EPUB belong together is the library scan's
 * decision (@prosodio/corpus), the same one the player and the lab use.
 */

export interface AlignableBook {
  /** The library's book id. */
  id: string;
  root: RootName;
  base: string;
  vtt: string;
  m4b: string;
  epub: string;
  /** m4b path relative to the root's corpora dir: what `-s` searches. */
  relPath: string;
}

/** `base` names the transcript, or the folder the scan left out. */
export type Exclusion =
  | { kind: "no-m4b"; root: RootName; base: string }
  | { kind: "no-epub"; root: RootName; base: string; m4b: string }
  | { kind: ScanFindingCode; root: RootName; base: string; detail: string };

export interface RootBooks {
  root: RootSet;
  /** false when either directory is missing (private corpus not mounted). */
  available: boolean;
  alignable: AlignableBook[];
  exclusions: Exclusion[];
}

export function listBooks(root: RootSet): RootBooks {
  if (!existsSync(root.transcriptionsDir) || !existsSync(root.corporaDir)) {
    return { root, available: false, alignable: [], exclusions: [] };
  }
  const { books, findings, transcriptsWithoutAudiobook } = scanRoot(root);

  const alignable: AlignableBook[] = [];
  const exclusions: Exclusion[] = [];
  for (const book of books) {
    if (!book.hasVtt) continue;
    const m4b = join(root.corporaDir, book.m4bRelPath);
    if (book.epubRelPath === null) {
      exclusions.push({
        kind: "no-epub",
        root: root.name,
        base: book.basename,
        m4b,
      });
      continue;
    }
    alignable.push({
      id: book.id,
      root: root.name,
      base: book.basename,
      vtt: join(root.transcriptionsDir, `${book.basename}.vtt`),
      m4b,
      epub: join(root.corporaDir, book.epubRelPath),
      relPath: book.m4bRelPath,
    });
  }
  for (const base of transcriptsWithoutAudiobook) {
    exclusions.push({ kind: "no-m4b", root: root.name, base });
  }
  // The scan's failures are the folders it left out of the library.
  for (const finding of findings) {
    if (finding.severity !== "failure") continue;
    exclusions.push({
      kind: finding.code,
      root: root.name,
      base: finding.relDir,
      detail: finding.detail,
    });
  }
  return { root, available: true, alignable, exclusions };
}

/**
 * Case-insensitive AND filter: every whitespace-delimited term must occur in
 * the book's corpus-relative path (which ends in the basename).
 */
export function filterBySearch(
  books: AlignableBook[],
  search: string,
): AlignableBook[] {
  const terms = search
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 0);
  if (terms.length === 0) return books;
  return books.filter((book) => {
    const key = book.relPath.toLowerCase();
    return terms.every((term) => key.includes(term));
  });
}
