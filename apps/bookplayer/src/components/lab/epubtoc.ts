/**
 * The EPUB TOC lab's measurements, shared by /lab/epubtoc and
 * /lab/epubtoc/$bookId. Runs the player's chapter code (the ebook chapters
 * policy and the chapter adapter) on one book in the browser, with
 * diagnostics the player never needs: both TOC sources, every candidate,
 * where epub.js's own reading lands today, rescue counts and text offsets.
 */
import {
  CANDIDATES,
  candidateHolds,
  epubjsReading,
  repairTargets,
} from "#/lib/ebook-chapters";
import type { CandidateName, EpubjsReading } from "#/lib/ebook-chapters";
import {
  bookPaths,
  checkChapterTargets,
  detachedSectionLoader,
  epubjsTocSource,
  findAnchors,
  loadToc,
  textOffset,
} from "#/lib/ebook-chapter-adapter";
import type {
  ChapterTargets,
  TocLoad,
  TocSource,
} from "#/lib/ebook-chapter-adapter";

/** Two ebook chapter targets in one file at most this many characters of
 * text apart are "close": candidates for a two-chapters-on-one-page check. */
export const SAME_PAGE_CHARS = 1000;

/** A book that has not opened by then is reported as failed. */
const OPEN_TIMEOUT_MS = 60_000;

/** Where epub.js's own reading of one target leads today, and whether its
 * file and anchor exist; null reading for an entry with no target. */
export interface TodayReading {
  reading: EpubjsReading | null;
  holds: boolean;
}

export interface SourceAnalysis {
  load: TocLoad;
  targets: ChapterTargets | null;
  /** Per entry. */
  today: Array<TodayReading>;
  /** Text offset per entry (null = broken or unmeasured). */
  offsets: Array<number | null>;
}

export interface BookTocAnalysis {
  /** The source epub.js reads, and the player with it. */
  tocSource: TocSource | null;
  nav: SourceAnalysis;
  ncx: SourceAnalysis;
  ms: number;
}

function withTimeout<T>(promise: Promise<T>, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${what} timed out`)),
      OPEN_TIMEOUT_MS,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export async function analyseBook(bookId: string): Promise<BookTocAnalysis> {
  const started = performance.now();
  const { default: ePub } = await import("epubjs");
  const book = ePub(`/api/epub/${bookId}`, { openAs: "epub" });
  try {
    // The spine is unpacked before resource replacement and the navigation
    // load; neither is waited on.
    await withTimeout(book.loaded.spine, "opening the book");
    const load = detachedSectionLoader(book);
    const analyse = async (source: TocSource): Promise<SourceAnalysis> => {
      const toc = await loadToc(book, source);
      if (toc.status !== "loaded") {
        return { load: toc, targets: null, today: [], offsets: [] };
      }
      const paths = bookPaths(book, toc.path);
      const targets = await checkChapterTargets(toc.nodes, paths, load);
      const readings = targets.entries.map((entry) =>
        entry.target === "" ? null : epubjsReading(entry.target, paths),
      );
      const checks = new Map<string, Set<string>>();
      for (const reading of readings) {
        if (reading?.spineHref == null || reading.anchor === null) continue;
        const anchors = checks.get(reading.spineHref) ?? new Set<string>();
        anchors.add(reading.anchor);
        checks.set(reading.spineHref, anchors);
      }
      const foundToday = await findAnchors(checks, load);
      const today = readings.map((reading): TodayReading => ({
        reading,
        holds:
          reading?.spineHref != null &&
          (reading.anchor === null ||
            (foundToday.get(reading.spineHref)?.has(reading.anchor) ?? false)),
      }));
      const offsets: Array<number | null> = [];
      for (const resolution of targets.resolutions) {
        offsets.push(
          resolution.kind === "broken"
            ? null
            : await textOffset(resolution.spineHref, resolution.anchor, load),
        );
      }
      return { load: toc, targets, today, offsets };
    };
    const nav = await analyse("nav");
    const ncx = await analyse("ncx");
    return {
      tocSource: epubjsTocSource(book),
      nav,
      ncx,
      ms: Math.round(performance.now() - started),
    };
  } finally {
    try {
      book.destroy();
    } catch {
      /* already torn down */
    }
  }
}

/** How one ebook chapter's target fared. "direct": epub.js's own reading
 * already lands there today; otherwise the candidate that repaired it,
 * "descendant" for an entry with no target, or "broken". */
export type Outcome = "direct" | CandidateName | "descendant" | "broken";

export function outcomes(
  targets: ChapterTargets,
  today: ReadonlyArray<TodayReading>,
): Array<Outcome> {
  return targets.resolutions.map((resolution, i) => {
    if (resolution.kind !== "resolved") return resolution.kind;
    const reading = today[i];
    return reading?.holds &&
      reading.reading?.spineHref === resolution.spineHref &&
      reading.reading.anchor === resolution.anchor
      ? "direct"
      : resolution.candidate;
  });
}

export interface SourceSummary {
  chapters: number;
  /** Nesting levels (1 = flat). */
  levels: number;
  /** Files holding more than one ebook chapter target. */
  multiChapterFiles: number;
  outcomes: Record<Outcome, number>;
  externals: number;
  /** Entries with a target that epub.js's own reading leaves broken today. */
  brokenToday: number;
  /** Unique rescues: candidates whose removal from the production set
   * leaves this book with more broken chapters (nothing else in the set
   * fixes them). */
  uniqueRescues: Array<CandidateName>;
  /** Candidates that, on their own, fix a chapter epub.js's reading leaves
   * broken today. */
  rescuesVsToday: Array<CandidateName>;
  /** Entries whose TOC-relative reading and epub.js's reading land on
   * different spine files. */
  conflicts: number;
  /** Pairs of entries sharing one target exactly. */
  sameTarget: number;
  /** Pairs of distinct targets in one file within SAME_PAGE_CHARS. */
  close: number;
  /** Smallest text gap between two distinct targets in one file. */
  minGap: number | null;
}

const OUTCOMES: Array<Outcome> = [
  "direct",
  ...CANDIDATES,
  "descendant",
  "broken",
];

function brokenCount(
  targets: ChapterTargets,
  allowed: ReadonlyArray<CandidateName>,
): number {
  return repairTargets(targets.plan, targets.found, allowed).filter(
    (resolution) => resolution.kind === "broken",
  ).length;
}

export function summarise(source: SourceAnalysis): SourceSummary | null {
  const { targets } = source;
  if (!targets) return null;
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<
    Outcome,
    number
  >;
  for (const outcome of outcomes(targets, source.today)) counts[outcome]++;

  const broken = counts.broken;
  const uniqueRescues = CANDIDATES.filter(
    (name) =>
      brokenCount(
        targets,
        CANDIDATES.filter((other) => other !== name),
      ) > broken,
  );
  const brokenTodayAt = targets.entries.map(
    (entry, i) => entry.target !== "" && !source.today[i]?.holds,
  );
  const brokenToday = brokenTodayAt.filter(Boolean).length;
  const rescuesVsToday = CANDIDATES.filter((name) =>
    targets.plan.candidates.some((list, i) => {
      const candidate = list.find((c) => c.name === name);
      return (
        brokenTodayAt[i] === true &&
        candidate !== undefined &&
        candidateHolds(candidate, targets.found)
      );
    }),
  );

  let conflicts = 0;
  targets.plan.candidates.forEach((list, i) => {
    const tocRelative = list.find((c) => c.name === "toc-relative")?.spineHref;
    const today = source.today[i]?.reading?.spineHref;
    if (tocRelative && today && tocRelative !== today) conflicts++;
  });

  // Targets per file, with their text offsets, for the same-page measures.
  const byFile = new Map<
    string,
    Array<{ anchor: string | null; offset: number | null }>
  >();
  targets.resolutions.forEach((resolution, i) => {
    if (resolution.kind === "broken") return;
    let list = byFile.get(resolution.spineHref);
    if (!list) {
      list = [];
      byFile.set(resolution.spineHref, list);
    }
    list.push({ anchor: resolution.anchor, offset: source.offsets[i] ?? null });
  });
  let multiChapterFiles = 0;
  let sameTarget = 0;
  let close = 0;
  let minGap: number | null = null;
  for (const list of byFile.values()) {
    if (list.length > 1) multiChapterFiles++;
    const seen = new Map<string, number>();
    for (const { anchor } of list) {
      const key = anchor ?? "";
      const count = seen.get(key) ?? 0;
      sameTarget += count;
      seen.set(key, count + 1);
    }
    const distinct = new Map<string, number>();
    for (const { anchor, offset } of list) {
      if (offset !== null) distinct.set(anchor ?? "", offset);
    }
    const sorted = [...distinct.values()].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      const gap = (sorted[i] ?? 0) - (sorted[i - 1] ?? 0);
      if (gap <= SAME_PAGE_CHARS) close++;
      if (minGap === null || gap < minGap) minGap = gap;
    }
  }

  return {
    chapters: targets.entries.length,
    levels: targets.entries.reduce((max, e) => Math.max(max, e.depth + 1), 0),
    multiChapterFiles,
    outcomes: counts,
    externals: targets.externals,
    brokenToday,
    uniqueRescues,
    rescuesVsToday,
    conflicts,
    sameTarget,
    close,
    minGap,
  };
}
