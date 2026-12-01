/**
 * Ebook chapters policy. Pure: plain strings, sets and numbers in, decisions
 * out; no epub.js, DOM or React. The chapter adapter feeds it what the EPUB
 * holds and carries out what it decides.
 *
 * Target repair (this file, today): an ebook chapter's target as written may
 * lead nowhere epub.js can find. The TOC is first shaped (external targets
 * dropped, their nested entries kept), then each target is tried as an
 * ordered list of candidates, each a `{ path, anchor }` pair; the first whose
 * spine item and anchor both exist wins. A missing anchor falls through: a
 * pick must never land silently at the start of the file.
 *
 *  1. `toc-relative`: resolved against the TOC file, as the EPUB standard
 *     says (the base is the TOC file's package-relative path);
 *  2. `path-end`: a spine item whose path ends with the target's, or the
 *     other way round, on whole path components, unique matches only;
 *  3. `other-extension`: the same, with `.html` and `.xhtml` swapped.
 *
 * epub.js's own reading (the target read against the package) is not a
 * candidate: wherever it works, `toc-relative` lands on the same file. It
 * stays available as `epubjsReading`, a diagnostic of what epub.js does.
 *
 * An entry with no target (a part heading) goes to its first navigable
 * descendant in TOC preorder, else it is broken.
 *
 * Paths are compared percent-decoded, on whole components; spine hrefs are
 * returned as epub.js writes them.
 */

/** One TOC entry as the EPUB wrote it, nested. */
export interface TocNode {
  label: string;
  /** The chapter target as written in the TOC file; "" when it has none. */
  target: string;
  children: ReadonlyArray<TocNode>;
}

/** One ebook chapter, in TOC preorder, once the TOC is shaped. */
export interface TocEntry {
  label: string;
  /** 0 = top level. */
  depth: number;
  /** As written; "" when it has none. */
  target: string;
  /** One past this entry's last descendant, as an index into the entries. */
  end: number;
}

export interface ShapedToc {
  entries: Array<TocEntry>;
  /** External targets dropped while shaping. */
  externals: number;
}

export type CandidateName = "toc-relative" | "path-end" | "other-extension";

/** The production candidate order. */
export const CANDIDATES: ReadonlyArray<CandidateName> = [
  "toc-relative",
  "path-end",
  "other-extension",
];

/** One candidate reading of a chapter target. */
export interface Candidate {
  name: CandidateName;
  /** The package-relative path this reading gives (decoded); null when it
   * gives none, e.g. `path-end` for a fragment-only target. */
  path: string | null;
  /** Decoded fragment; null = the start of the file. */
  anchor: string | null;
  /** The spine item it lands on, as epub.js writes its href; null when none,
   * or when a path-end or extension match is not unique. */
  spineHref: string | null;
  /** How many spine items the reading matched (>1 = rejected as ambiguous). */
  matches: number;
}

/** What the EPUB offers the policy: the TOC file and the spine, both as
 * package-relative hrefs as written. */
export interface BookPaths {
  tocPath: string;
  spine: ReadonlyArray<string>;
}

/** Anchors found, per spine href. Only anchors the plan asked for need be
 * listed. */
export type FoundAnchors = ReadonlyMap<string, ReadonlySet<string>>;

export interface RepairPlan {
  entries: ReadonlyArray<TocEntry>;
  /** Every candidate reading per entry, in production order; empty for an
   * entry with no target. */
  candidates: ReadonlyArray<ReadonlyArray<Candidate>>;
  /** Anchors the adapter must look up, grouped by spine href (one detached
   * load per file). */
  anchorChecks: ReadonlyMap<string, ReadonlySet<string>>;
}

export type TargetResolution =
  | {
      kind: "resolved";
      candidate: CandidateName;
      spineHref: string;
      anchor: string | null;
    }
  /** No target of its own: lands where its first navigable descendant does. */
  | {
      kind: "descendant";
      /** Index of that descendant in the entries. */
      entry: number;
      spineHref: string;
      anchor: string | null;
    }
  | { kind: "broken" };

const EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;
/** A web or mail address hidden in a path once decoded, as some producers
 * write it (`text/mailto%3aname%40example.com`). */
const ENCODED_EXTERNAL = /(?:^|\/)(?:mailto|https?):/i;

export function isExternalTarget(target: string): boolean {
  const trimmed = target.trim();
  return EXTERNAL.test(trimmed) || ENCODED_EXTERNAL.test(decode(trimmed));
}

/** Flatten the TOC into preorder entries. An external target is dropped and
 * its nested entries take its place, one level up. */
export function shapeToc(nodes: ReadonlyArray<TocNode>): ShapedToc {
  const entries: Array<TocEntry> = [];
  let externals = 0;
  const walk = (list: ReadonlyArray<TocNode>, depth: number) => {
    for (const node of list) {
      const target = node.target.trim();
      if (isExternalTarget(target)) {
        externals++;
        walk(node.children, depth);
        continue;
      }
      const index = entries.length;
      entries.push({ label: node.label, depth, target, end: index + 1 });
      walk(node.children, depth + 1);
      const entry = entries[index];
      if (entry) entry.end = entries.length;
    }
  };
  walk(nodes, 0);
  return { entries, externals };
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Path components with "." dropped and ".." applied; a ".." that climbs
 * above the start is kept. */
function components(path: string): Array<string> {
  const out: Array<string> = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && out.length > 0 && out[out.length - 1] !== "..") {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out;
}

function splitTarget(target: string): { path: string; anchor: string | null } {
  const hash = target.indexOf("#");
  const rawPath = hash === -1 ? target : target.slice(0, hash);
  const rawAnchor = hash === -1 ? "" : target.slice(hash + 1);
  return {
    path: decode(rawPath),
    anchor: rawAnchor === "" ? null : decode(rawAnchor),
  };
}

/** `path` read against the folder of `baseFile`, both package-relative. */
function resolveAgainst(baseFile: string, path: string): string {
  const base = components(decode(baseFile));
  // Fragment-only: the TOC file itself.
  if (path === "") return base.join("/");
  if (path.startsWith("/")) return components(path).join("/");
  base.pop();
  return components([...base, path].join("/")).join("/");
}

/** Whole-component suffix test: `short` ends `long`. */
function endsWith(long: ReadonlyArray<string>, short: ReadonlyArray<string>) {
  if (short.length === 0 || short.length > long.length) return false;
  const offset = long.length - short.length;
  return short.every((part, i) => long[offset + i] === part);
}

/** Leading ".." carry no name to match on. */
function named(parts: ReadonlyArray<string>): ReadonlyArray<string> {
  let start = 0;
  while (parts[start] === "..") start++;
  return parts.slice(start);
}

function swapExtension(name: string): string | null {
  if (/\.xhtml$/i.test(name)) return name.replace(/\.xhtml$/i, ".html");
  if (/\.html$/i.test(name)) return name.replace(/\.html$/i, ".xhtml");
  return null;
}

interface SpineIndex {
  byPath: Map<string, string>;
  /** Named components and href of each distinct spine item. */
  items: Array<{ parts: ReadonlyArray<string>; href: string }>;
}

function indexSpine(spine: ReadonlyArray<string>): SpineIndex {
  const byPath = new Map<string, string>();
  const items: SpineIndex["items"] = [];
  for (const href of spine) {
    const parts = components(decode(href.split("#")[0] ?? ""));
    const path = parts.join("/");
    if (byPath.has(path)) continue;
    byPath.set(path, href);
    items.push({ parts: named(parts), href });
  }
  return { byPath, items };
}

function exact(
  name: CandidateName,
  path: string | null,
  anchor: string | null,
  spine: SpineIndex,
): Candidate {
  const spineHref = path === null ? null : (spine.byPath.get(path) ?? null);
  return { name, path, anchor, spineHref, matches: spineHref ? 1 : 0 };
}

function pathEnd(
  name: CandidateName,
  parts: ReadonlyArray<string> | null,
  anchor: string | null,
  spine: SpineIndex,
): Candidate {
  if (parts === null || parts.length === 0) {
    return { name, path: null, anchor, spineHref: null, matches: 0 };
  }
  const hits = spine.items.filter(
    (item) => endsWith(item.parts, parts) || endsWith(parts, item.parts),
  );
  const only = hits.length === 1 ? hits[0] : undefined;
  return {
    name,
    path: parts.join("/"),
    anchor,
    spineHref: only ? only.href : null,
    matches: hits.length,
  };
}

/** Every candidate reading of one target, in production order. */
export function candidatesFor(
  target: string,
  book: BookPaths,
): Array<Candidate> {
  return candidatesWith(target, book.tocPath, indexSpine(book.spine));
}

function candidatesWith(
  target: string,
  tocPath: string,
  spine: SpineIndex,
): Array<Candidate> {
  const { path, anchor } = splitTarget(target.trim());
  const written = path === "" ? null : components(path);
  const writtenNamed = written === null ? null : named(written);
  const last = writtenNamed?.[writtenNamed.length - 1];
  const swapped = last === undefined ? null : swapExtension(last);
  return [
    exact("toc-relative", resolveAgainst(tocPath, path), anchor, spine),
    pathEnd("path-end", writtenNamed, anchor, spine),
    pathEnd(
      "other-extension",
      writtenNamed === null || swapped === null
        ? null
        : [...writtenNamed.slice(0, -1), swapped],
      anchor,
      spine,
    ),
  ];
}

/** Where epub.js's own reading of a target leads: the path read against the
 * package. A diagnostic of today's behaviour, never a candidate. */
export interface EpubjsReading {
  path: string | null;
  anchor: string | null;
  spineHref: string | null;
}

export function epubjsReading(target: string, book: BookPaths): EpubjsReading {
  const { path, anchor } = splitTarget(target.trim());
  if (path === "") return { path: null, anchor, spineHref: null };
  const read = components(path).join("/");
  return {
    path: read,
    anchor,
    spineHref: indexSpine(book.spine).byPath.get(read) ?? null,
  };
}

/** Every candidate of every entry, and the anchors they need checked. */
export function planTargetRepair(
  entries: ReadonlyArray<TocEntry>,
  book: BookPaths,
): RepairPlan {
  const spine = indexSpine(book.spine);
  const anchorChecks = new Map<string, Set<string>>();
  const candidates = entries.map((entry) => {
    if (entry.target === "") return [];
    const list = candidatesWith(entry.target, book.tocPath, spine);
    for (const candidate of list) {
      if (candidate.spineHref === null || candidate.anchor === null) continue;
      let anchors = anchorChecks.get(candidate.spineHref);
      if (!anchors) {
        anchors = new Set();
        anchorChecks.set(candidate.spineHref, anchors);
      }
      anchors.add(candidate.anchor);
    }
    return list;
  });
  return { entries, candidates, anchorChecks };
}

/** A candidate wins when its spine item and its anchor both exist. */
export function candidateHolds(
  candidate: Candidate,
  found: FoundAnchors,
): candidate is Candidate & { spineHref: string } {
  if (candidate.spineHref === null) return false;
  if (candidate.anchor === null) return true;
  return found.get(candidate.spineHref)?.has(candidate.anchor) ?? false;
}

/** Resolve every entry with the given candidates, in production order
 * (a subset lets the lab measure what each candidate rescues). */
export function repairTargets(
  plan: RepairPlan,
  found: FoundAnchors,
  allowed: ReadonlyArray<CandidateName> = CANDIDATES,
): Array<TargetResolution> {
  const resolutions = plan.entries.map((_, i): TargetResolution => {
    for (const winner of plan.candidates[i] ?? []) {
      if (!allowed.includes(winner.name) || !candidateHolds(winner, found)) {
        continue;
      }
      return {
        kind: "resolved",
        candidate: winner.name,
        spineHref: winner.spineHref,
        anchor: winner.anchor,
      };
    }
    return { kind: "broken" };
  });
  plan.entries.forEach((entry, i) => {
    if (entry.target !== "") return;
    for (let j = i + 1; j < entry.end; j++) {
      const descendant = resolutions[j];
      if (descendant?.kind === "resolved") {
        resolutions[i] = {
          kind: "descendant",
          entry: j,
          spineHref: descendant.spineHref,
          anchor: descendant.anchor,
        };
        return;
      }
    }
  });
  return resolutions;
}

/** Opaque id of one ebook chapter, stable while its book is open. */
export type EbookChapterId = string & { readonly __ebookChapterId: true };

/** One ebook chapter as the ebook panel lists it: no target, position or
 * candidate leaves the ebook panel's chapter code. */
export interface EbookChapter {
  id: EbookChapterId;
  label: string;
  /** 0 = top level. */
  depth: number;
  /** No candidate resolves it: listed, never navigable. */
  broken: boolean;
}

/** The id of the entry at this index in the shaped TOC. */
export function ebookChapterId(index: number): EbookChapterId {
  return `chapter-${index}` as EbookChapterId;
}

/** The ebook chapters, in TOC preorder, from the shaped TOC and its
 * resolutions (same order). */
export function ebookChapters(
  entries: ReadonlyArray<TocEntry>,
  resolutions: ReadonlyArray<TargetResolution>,
): Array<EbookChapter> {
  return entries.map((entry, i) => ({
    id: ebookChapterId(i),
    label: entry.label,
    depth: entry.depth,
    broken: (resolutions[i]?.kind ?? "broken") === "broken",
  }));
}

/** What the ebook panel publishes for an open book, all at once: its ebook
 * chapters, the one on screen (null: the placeholder), and whether `«` and
 * `»` have somewhere to go from the displayed page. */
export interface EbookChapterSnapshot {
  chapters: ReadonlyArray<EbookChapter>;
  onScreenId: EbookChapterId | null;
  canStep: { back: boolean; forward: boolean };
}

/** No book open, or its ebook chapters not loaded yet. */
export const NO_CHAPTER_SNAPSHOT: EbookChapterSnapshot = {
  chapters: [],
  onScreenId: null,
  canStep: { back: false, forward: false },
};

/** Orders two positions in reading order: <0, 0 or >0. */
export type ComparePositions<TPosition> = (
  a: TPosition,
  b: TPosition,
) => number;

/** Everything displayed (a two-page spread included), as positions. Where
 * a page is taken, null means its bounds are missing: the page is unknown. */
export interface DisplayedPage<TPosition> {
  start: TPosition;
  end: TPosition;
}

export type ChapterOnScreen =
  /** No page bounds: nothing can be said. */
  | { kind: "unknown-page" }
  /** No resolved chapter starts at or before the page's end. */
  | { kind: "placeholder" }
  | { kind: "chapter"; id: EbookChapterId };

/**
 * The ebook chapter on screen: the latest chapter position at or before the
 * end of the displayed page, so a heading visible mid-page counts. Ties go
 * to the greatest depth, then to TOC order. Positions are in reading order,
 * whatever order the TOC lists them in.
 *
 * `starts` holds each entry's position, same order as `entries`; null for a
 * broken chapter or one whose position is not known.
 */
export function chapterOnScreen<TPosition>(
  entries: ReadonlyArray<Pick<TocEntry, "depth">>,
  starts: ReadonlyArray<TPosition | null>,
  page: DisplayedPage<TPosition> | null,
  compare: ComparePositions<TPosition>,
): ChapterOnScreen {
  if (page === null) return { kind: "unknown-page" };
  const index = onScreenIndex(entries, starts, page, compare);
  return index === null
    ? { kind: "placeholder" }
    : { kind: "chapter", id: ebookChapterId(index) };
}

function onScreenIndex<TPosition>(
  entries: ReadonlyArray<Pick<TocEntry, "depth">>,
  starts: ReadonlyArray<TPosition | null>,
  page: DisplayedPage<TPosition>,
  compare: ComparePositions<TPosition>,
): number | null {
  let best: { index: number; start: TPosition; depth: number } | null = null;
  for (const [index, start] of starts.entries()) {
    if (start === null || compare(start, page.end) > 0) continue;
    const depth = entries[index]?.depth ?? 0;
    if (best !== null) {
      const order = compare(start, best.start);
      if (order < 0 || (order === 0 && depth <= best.depth)) continue;
    }
    best = { index, start, depth };
  }
  return best?.index ?? null;
}

export type ChapterStep =
  /** No page bounds: no step is taken. */
  | { kind: "unknown-page" }
  /** Nowhere to go this way: the control is disabled. */
  | { kind: "none" }
  | { kind: "chapter"; id: EbookChapterId };

/**
 * Where `«` (-1) and `»` (+1) land: only where the selector could, and
 * always somewhere off the displayed page, so every press makes visible
 * progress.
 *
 * - `«`: the start of the ebook chapter on screen if it started before the
 *   page; otherwise the nearest earlier target off the page.
 * - `»`: the nearest target beyond the page.
 *
 * Broken chapters (a null start) are skipped. `visible` is the adapter's
 * answer to whether a position shows on the displayed page, leading edge
 * included; entries that share a page are passed over together. Positions
 * that tie go to the greatest depth, then to TOC order, as on screen.
 */
export function stepChapter<TPosition>(
  direction: -1 | 1,
  entries: ReadonlyArray<Pick<TocEntry, "depth">>,
  starts: ReadonlyArray<TPosition | null>,
  page: DisplayedPage<TPosition> | null,
  compare: ComparePositions<TPosition>,
  visible: (position: TPosition) => boolean,
): ChapterStep {
  if (page === null) return { kind: "unknown-page" };
  if (direction < 0) {
    const onScreen = onScreenIndex(entries, starts, page, compare);
    const start = onScreen === null ? null : starts[onScreen];
    if (onScreen !== null && start != null && !visible(start)) {
      return { kind: "chapter", id: ebookChapterId(onScreen) };
    }
  }
  let best: { index: number; start: TPosition; depth: number } | null = null;
  for (const [index, start] of starts.entries()) {
    if (start === null || visible(start)) continue;
    const off =
      direction < 0
        ? compare(start, page.start) < 0
        : compare(start, page.end) > 0;
    if (!off) continue;
    const depth = entries[index]?.depth ?? 0;
    if (best !== null) {
      // Nearest first: the latest before the page, the earliest beyond it.
      const order = direction * compare(start, best.start);
      if (order > 0 || (order === 0 && depth <= best.depth)) continue;
    }
    best = { index, start, depth };
  }
  return best === null
    ? { kind: "none" }
    : { kind: "chapter", id: ebookChapterId(best.index) };
}
