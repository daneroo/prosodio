/**
 * The transcribe TUI's library: untranscribed books and library totals from
 * the corpus scan, and the disk used by the transcription cache and
 * transcription work. No drawing.
 */
import { resolveRoot } from "@prosodio/config";
import {
  type CorpusRoot,
  type MatchClass,
  probeFile,
  scanRoot,
} from "@prosodio/corpus";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { config } from "../config.ts";

/** An untranscribed book: an audiobook with no transcript yet. */
export interface Book {
  /** The m4b's basename, without extension. */
  name: string;
  /** Absolute path of the m4b. */
  path: string;
  mtimeMs: number;
  sizeBytes: number;
  /** An ebook matches the audiobook (exact or near name). */
  hasEbook: boolean;
}

/** Whole-library totals: every m4b, those with an ebook, those with a VTT. */
export interface LibraryTotals {
  m4b: number;
  epub: number;
  vtt: number;
}

export interface Usage {
  count: number;
  bytes: number;
}

/** Cache: files. Work: runs (one folder each). */
export interface Storage {
  cache: Usage;
  work: Usage;
}

export interface Library {
  load(): { books: Book[]; totals: LibraryTotals };
  /** The audiobook's duration in seconds, or null when it cannot be read. */
  probeDuration(path: string): Promise<number | null>;
  storage(): Storage;
}

/** The real library: the private root, and transcribe's cache and work.
 * Resolves the root now, so a missing one fails before the screen opens. */
export function createLibrary(): Library {
  const root = privateRoot();
  return {
    load: () => loadLibrary(root),
    probeDuration: async (path) => (await probeFile(path)).durationSec,
    storage: () =>
      measureStorage({ cacheDir: config.cacheDir, workDir: config.workDir }),
  };
}

/** The private root, failing loudly when its folders are missing (an
 * unmounted volume must not look like an empty library). */
function privateRoot(): CorpusRoot {
  // The name is fixed, so resolveRoot's selection-variable message never shows.
  return resolveRoot(config.repoRoot, process.env, "private", "root");
}

/** The ebook match rule shared with the bookplayer. */
const hasEbook = (match: MatchClass) => match === "exact" || match === "near";

export function loadLibrary(root: CorpusRoot): {
  books: Book[];
  totals: LibraryTotals;
} {
  const all = scanRoot(root).books;
  return {
    books: all
      .filter((b) => !b.hasVtt)
      .map((b) => ({
        name: b.basename,
        path: join(root.corporaDir, b.m4bRelPath),
        mtimeMs: b.fingerprint.mtimeMs,
        sizeBytes: b.fingerprint.size,
        hasEbook: hasEbook(b.epubMatch),
      })),
    totals: {
      m4b: all.length,
      epub: all.filter((b) => hasEbook(b.epubMatch)).length,
      vtt: all.filter((b) => b.hasVtt).length,
    },
  };
}

/** Cache: every file, at any depth. Work: one run per top-level folder. A
 * missing folder measures zero. */
export function measureStorage(dirs: {
  cacheDir: string;
  workDir: string;
}): Storage {
  return {
    cache: filesUnder(dirs.cacheDir),
    work: {
      count: entries(dirs.workDir).filter((e) => e.isDirectory()).length,
      bytes: filesUnder(dirs.workDir).bytes,
    },
  };
}

/** Count and total size of the files under `dir`, at any depth. */
function filesUnder(dir: string): Usage {
  const usage = { count: 0, bytes: 0 };
  for (const e of entries(dir)) {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      const inner = filesUnder(path);
      usage.count += inner.count;
      usage.bytes += inner.bytes;
    } else {
      usage.count++;
      usage.bytes += statSync(path).size;
    }
  }
  return usage;
}

function entries(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}
