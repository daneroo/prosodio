// PROTOTYPE (throwaway): data for the transcribe TUI look-and-feel prototype.
// Reads the real library read-only. Deleted before the spec's PR.
import { resolveRoots } from "@prosodio/config";
import { probeFile, scanRoot } from "@prosodio/corpus";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { config } from "../lib/config.ts";

const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

export interface Book {
  name: string;
  path: string;
  mtimeMs: number;
  sizeBytes: number;
  hasEbook: boolean;
}

export interface LibraryCounts {
  m4b: number;
  epub: number;
  vtt: number;
}

export function loadLibrary(): { books: Book[]; counts: LibraryCounts } {
  const root = resolveRoots(REPO_ROOT, process.env).find(
    (r) => r.name === "private",
  )!;
  const all = scanRoot(root).books;
  const counts = {
    m4b: all.length,
    epub: all.filter((b) => b.epubMatch === "exact" || b.epubMatch === "near")
      .length,
    vtt: all.filter((b) => b.hasVtt).length,
  };
  return { books: toBooks(all, root.corporaDir), counts };
}

export function loadUntranscribed(): Book[] {
  return loadLibrary().books;
}

function toBooks(
  all: ReturnType<typeof scanRoot>["books"],
  corporaDir: string,
): Book[] {
  const root = { corporaDir };
  return all
    .filter((b) => !b.hasVtt)
    .map((b) => ({
      name: b.basename,
      path: join(root.corporaDir, b.m4bRelPath),
      mtimeMs: b.fingerprint.mtimeMs,
      sizeBytes: b.fingerprint.size,
      hasEbook: b.epubMatch === "exact" || b.epubMatch === "near",
    }));
}

export async function probeDuration(path: string): Promise<number | null> {
  return (await probeFile(path)).durationSec;
}

export interface Usage {
  count: number;
  bytes: number;
}

function usage(dir: string, depth: number): Usage {
  let count = 0;
  let bytes = 0;
  const walk = (d: string): number => {
    let total = 0;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      total += e.isDirectory() ? walk(p) : statSync(p).size;
      if (e.isFile() && depth === 0) count++;
    }
    return total;
  };
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (depth === 1 && e.isDirectory()) count++;
      bytes += e.isDirectory() ? walk(p) : statSync(p).size;
      if (depth === 0 && e.isFile()) count++;
    }
  } catch {
    // missing dir: zero usage
  }
  return { count, bytes };
}

export function readStorage(): { cache: Usage; work: Usage } {
  return { cache: usage(config.cacheDir, 0), work: usage(config.workDir, 1) };
}

export const gib = (bytes: number) =>
  bytes >= 2 ** 30
    ? `${(bytes / 2 ** 30).toFixed(1)}G`
    : `${Math.round(bytes / 2 ** 20)}M`;

export const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Go-style duration without seconds: 12h23m, 45m. */
export const hm = (sec: number) => {
  const m = Math.round(sec / 60);
  return m >= 60
    ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`
    : `${m}m`;
};

/** Go-style duration with seconds: 5m12s, 1h02m03s. */
export const hms = (sec: number) => {
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h
    ? `${h}h${String(m).padStart(2, "0")}m${String(r).padStart(2, "0")}s`
    : m
      ? `${m}m${String(r).padStart(2, "0")}s`
      : `${r}s`;
};

/**
 * Shorten "Author - Series NN - Title" by part: middle parts first (keep their
 * end, where the number is), then the author (keep the last name), then the
 * title's end. A name without " - " is cut in the middle.
 */
export function shortenName(name: string, width: number): string {
  if (name.length <= width) return name;
  if (width < 4) return name.slice(0, width);
  const parts = name.split(" - ");
  if (parts.length === 1) {
    const head = Math.ceil((width - 1) * 0.4);
    return (
      name.slice(0, head) + "…" + name.slice(name.length - (width - 1 - head))
    );
  }
  const keepEnd = (s: string, n: number) =>
    s.length <= n ? s : "…" + s.slice(s.length - Math.max(0, n - 1));
  const len = () => parts.join(" - ").length;
  // 1. middle parts, down to 6 chars each
  for (let i = 1; i < parts.length - 1 && len() > width; i++) {
    parts[i] = keepEnd(
      parts[i]!,
      Math.max(6, parts[i]!.length - (len() - width)),
    );
  }
  // 2. author: drop first names word by word, down to "…Lastname"
  const words = parts[0]!.split(" ");
  while (len() > width && words.length > 1) {
    words.shift();
    parts[0] = "…" + words.join(" ");
  }
  // 3. title end
  const joined = parts.join(" - ");
  return joined.length <= width ? joined : joined.slice(0, width - 1) + "…";
}
