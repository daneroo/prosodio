import type { RootSet } from "@prosodio/config";
import { normalizeBasename } from "@prosodio/corpus";
import { readdirSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

export interface CatalogBook {
  audioPath: string;
  relativePath: string;
  basename: string;
  mtimeMs: number;
  hasMatchingEbook: boolean;
  transcriptPath: string;
  processed: boolean;
  outputConflict: boolean;
}

export interface Catalog {
  books: readonly CatalogBook[];
}

type CatalogRoots = Pick<RootSet, "corporaDir" | "transcriptionsDir">;

export function readCatalog(roots: CatalogRoots): Catalog {
  const corporaDir = resolve(roots.corporaDir);
  const books: CatalogBook[] = [];
  const outputCounts = new Map<string, number>();

  function visit(directory: string) {
    const entries = readdirSync(directory, { withFileTypes: true });
    const ebookNames = new Set(
      entries
        .filter(
          (entry) =>
            entry.isFile() && extname(entry.name).toLowerCase() === ".epub",
        )
        .map((entry) =>
          normalizeBasename(basename(entry.name, extname(entry.name))),
        ),
    );

    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      const ext = extname(entry.name);
      if (!entry.isFile() || ext.toLowerCase() !== ".m4b") continue;

      const name = basename(entry.name, ext);
      const transcriptPath = resolve(roots.transcriptionsDir, `${name}.vtt`);
      const key = outputKey(name);
      outputCounts.set(key, (outputCounts.get(key) ?? 0) + 1);
      books.push({
        audioPath: path,
        relativePath: relative(corporaDir, path),
        basename: name,
        mtimeMs: statSync(path).mtimeMs,
        hasMatchingEbook: ebookNames.has(normalizeBasename(name)),
        transcriptPath,
        processed:
          statSync(transcriptPath, { throwIfNoEntry: false })?.isFile() ??
          false,
        outputConflict: false,
      });
    }
  }

  visit(corporaDir);
  for (const book of books) {
    book.outputConflict = (outputCounts.get(outputKey(book.basename)) ?? 0) > 1;
  }
  books.sort(
    (a, b) =>
      b.mtimeMs - a.mtimeMs || a.relativePath.localeCompare(b.relativePath),
  );
  return { books };
}

export function isEligible(book: CatalogBook): boolean {
  return book.hasMatchingEbook && !book.processed && !book.outputConflict;
}

export function untranscribedBooks(catalog: Catalog): CatalogBook[] {
  return catalog.books.filter(isEligible);
}

// Treat case and canonical Unicode variants as collisions on all volumes.
function outputKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}
