/**
 * The transcribe TUI's library: untranscribed books and library totals from
 * the corpus scan, and the disk used by the transcription cache and
 * transcription work, which it also cleans. No drawing.
 */
import { resolveRoot, type RootSet } from "@prosodio/config";
import {
  type CorpusRoot,
  type MatchClass,
  probeFile,
  scanRoot,
} from "@prosodio/corpus";
import { readdirSync, realpathSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { config } from "../config.ts";
import type { BookRun } from "./transcribe-book.ts";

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
  /** Delete everything in the transcription cache and transcription work. */
  clean(): Promise<void>;
  /** Delete one successful run's transcription work folder and its book's
   * cached WAVs. */
  cleanRun(run: BookRun): Promise<void>;
}

/** The transcription cache and transcription work folders. */
export interface StorageDirs {
  cacheDir: string;
  workDir: string;
}

/** The real library: the private root, and transcribe's cache and work. */
export function createLibrary(root: CorpusRoot): Library {
  const dirs: StorageDirs = {
    cacheDir: config.cacheDir,
    workDir: config.workDir,
  };
  return {
    load: () => loadLibrary(root),
    probeDuration: async (path) => (await probeFile(path)).durationSec,
    storage: () => measureStorage(dirs),
    clean: () => cleanStorage(dirs),
    cleanRun: (run) => cleanBookRun(run, dirs),
  };
}

/** The private root, failing loudly when its folders are missing (an
 * unmounted volume must not look like an empty library). Its transcriptions
 * folder is both where the scan looks for VTTs and where runs write them. */
export function privateRoot(): RootSet {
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
export function measureStorage(dirs: StorageDirs): Storage {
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

/** Delete everything inside the cache and work folders, keeping the folders
 * themselves. A missing folder has nothing to delete. */
export async function cleanStorage(dirs: StorageDirs): Promise<void> {
  const paths = [dirs.cacheDir, dirs.workDir].flatMap((dir) =>
    entries(checkedRoot(dir)).map((e) => inside(dir, join(dir, e.name))),
  );
  await removeAll(paths);
}

/** Delete one successful run: its work folder and its book's cached WAVs,
 * nothing else. Refuses, deleting nothing, when any of them lies outside the
 * work or cache folder. */
export async function cleanBookRun(
  run: BookRun,
  dirs: StorageDirs,
): Promise<void> {
  const paths = [
    inside(dirs.workDir, run.workDir),
    ...run.wavCachePaths.map((p) => inside(dirs.cacheDir, p)),
  ];
  await removeAll(paths);
}

async function removeAll(paths: string[]) {
  for (const path of paths) await rm(path, { recursive: true, force: true });
}

/** `root`, when it can hold what cleaning deletes: an absolute path that is
 * not a filesystem root. Throws otherwise (an empty or wrong setting). */
function checkedRoot(root: string): string {
  if (!isAbsolute(root) || dirname(resolve(root)) === resolve(root))
    throw new Error(`refusing to clean: unsafe folder "${root}"`);
  return root;
}

/** `path`, resolved, when it lies strictly inside `root`, both as written
 * and through symlinks (its folder's real path inside the root's real path).
 * Throws otherwise. Deleting a symlink removes the link, not its target. */
function inside(root: string, path: string): string {
  const resolved = resolve(path);
  const real = join(realOr(dirname(resolved)), basename(resolved));
  if (
    !isAbsolute(path) ||
    !strictlyInside(resolve(checkedRoot(root)), resolved) ||
    !strictlyInside(realOr(resolve(root)), real)
  )
    throw new Error(`refusing to clean "${path}": outside "${root}"`);
  return resolved;
}

function strictlyInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return !!rel && !rel.startsWith("..") && !isAbsolute(rel);
}

/** The real path of `path`, or `path` itself when it does not exist. */
function realOr(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
