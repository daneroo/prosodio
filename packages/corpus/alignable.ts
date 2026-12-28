import { join } from "node:path";

import type { ScanResult } from "./scan.ts";
import type { CorpusRoot } from "./types.ts";

/** A book with both a transcript and an EPUB, and where the two are. */
export interface AlignableBook {
  id: string;
  base: string;
  vttPath: string;
  epubPath: string;
}

export interface AlignableBooks {
  books: Array<AlignableBook>;
  /** Folders the scan couldn't read: above 0, books may be missing here. */
  unreadableFolders: number;
}

/** The books of a scan that can be aligned, for every app; a scan the library
 *  saved will do too. */
export function alignableBooks(
  { corporaDir, transcriptionsDir }: Required<CorpusRoot>,
  { books, findings }: Pick<ScanResult, "books" | "findings">,
): AlignableBooks {
  return {
    books: books.flatMap(({ id, basename, hasVtt, epubRelPath }) =>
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
    ),
    unreadableFolders: findings.filter(({ code }) => code === "unreadable-dir")
      .length,
  };
}
