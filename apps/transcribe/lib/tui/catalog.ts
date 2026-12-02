import type { RootSet } from "@prosodio/config";
import { normalizeBasename } from "@prosodio/corpus";
import { parseVttProvenance } from "@prosodio/vtt";
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";

export interface CatalogBook {
  audioPath: string;
  relativePath: string;
  basename: string;
  mtimeMs: number;
  hasMatchingEbook: boolean;
  transcriptPath: string;
  processed: boolean;
  transcript?: TranscriptDetails;
  outputConflict: boolean;
}

interface TranscriptDetails {
  sizeBytes: number;
  durationSec?: number;
  generated?: string;
  elapsedMs?: number;
  throughput?: number;
}

export interface Catalog {
  books: readonly CatalogBook[];
}

type CatalogRoots = Pick<RootSet, "corporaDir" | "transcriptionsDir">;

export interface CatalogFilter {
  search?: string;
  requireEbook?: boolean;
  sort?: "newest" | "filename";
}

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
      const transcript = readTranscriptDetails(transcriptPath);
      const key = outputKey(name);
      outputCounts.set(key, (outputCounts.get(key) ?? 0) + 1);
      books.push({
        audioPath: path,
        relativePath: relative(corporaDir, path),
        basename: name,
        mtimeMs: statSync(path).mtimeMs,
        hasMatchingEbook: ebookNames.has(normalizeBasename(name)),
        transcriptPath,
        processed: transcript !== undefined,
        transcript,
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

export function readTranscriptDetails(
  path: string,
): TranscriptDetails | undefined {
  let details: TranscriptDetails | undefined;
  try {
    const stats = statSync(path, { throwIfNoEntry: false });
    if (!stats?.isFile()) return undefined;
    details = { sizeBytes: stats.size };
    const provenance = parseVttProvenance(readVttHeader(path));
    if (!provenance) return details;
    const { durationSec, generated, elapsedMs } = provenance;
    if (
      typeof durationSec === "number" &&
      Number.isFinite(durationSec) &&
      durationSec >= 0
    )
      details.durationSec = durationSec;
    if (
      typeof generated === "string" &&
      Number.isFinite(Date.parse(generated))
    ) {
      details.generated = generated;
    }
    if (
      typeof elapsedMs === "number" &&
      Number.isFinite(elapsedMs) &&
      elapsedMs > 0
    )
      details.elapsedMs = elapsedMs;
    if (details.durationSec !== undefined && details.elapsedMs !== undefined) {
      const throughput = details.durationSec / (details.elapsedMs / 1000);
      if (Number.isFinite(throughput)) details.throughput = throughput;
    }
  } catch {
    // An unreadable transcript still counts as processed.
  }
  return details;
}

export function isEligible(book: CatalogBook, requireEbook = true): boolean {
  return (
    (!requireEbook || book.hasMatchingEbook) &&
    !book.processed &&
    !book.outputConflict
  );
}

export function untranscribedBooks(
  catalog: Catalog,
  { search = "", requireEbook = true, sort = "newest" }: CatalogFilter = {},
): CatalogBook[] {
  let books = catalog.books.filter((book) => isEligible(book, requireEbook));
  for (const term of search.split(/\s+/u).filter(Boolean)) {
    if (!books.length) break;
    // The series script uses case-insensitive basic regular expressions.
    const result = Bun.spawnSync(["grep", "-iz", "-e", term], {
      stdin: Buffer.from(books.map((book) => book.audioPath).join("\0") + "\0"),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0) return [];
    const matches = new Set(result.stdout.toString().split("\0"));
    books = books.filter((book) => matches.has(book.audioPath));
  }
  if (sort === "filename") {
    books.sort(
      (a, b) =>
        a.basename.localeCompare(b.basename) ||
        a.relativePath.localeCompare(b.relativePath),
    );
  }
  return books;
}

// Treat case and canonical Unicode variants as collisions on all volumes.
function outputKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

function readVttHeader(path: string): string {
  const fd = openSync(path, "r");
  const chunk = Buffer.alloc(4096);
  const decoder = new TextDecoder();
  let header = "";
  try {
    for (;;) {
      const count = readSync(fd, chunk, 0, chunk.length, null);
      if (!count) return header + decoder.decode();
      header += decoder.decode(chunk.subarray(0, count), { stream: true });
      // The file-level provenance is the second VTT block.
      if (header.split(/\n\s*\n/u, 3).length === 3) return header;
    }
  } finally {
    closeSync(fd);
  }
}
