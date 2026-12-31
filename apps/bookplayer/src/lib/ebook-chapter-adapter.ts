/**
 * Chapter adapter: the epub.js-facing half of the ebook chapter code; the
 * ebook chapters policy (ebook-chapters.ts) is the other, pure half.
 *
 * - Loads the nav and the NCX independently, each through epub.js's own
 *   `Navigation` parser and `book.load` (the archive epub.js reads), so the
 *   TOC is the one the player sees. epub.js itself loads only one source
 *   (`navPath || ncxPath`), and a failed load leaves its navigation promise
 *   pending; loading here never waits on it.
 * - Checks the policy's candidates: spine items from the spine, files and
 *   anchors on detached section loads grouped by file. Never
 *   `Section.load()`, which mutates the Section the rendition displays from
 *   and has wedged its display queue.
 *
 * - Gives the ebook panel its ebook chapters (`loadEbookChapters`) and keeps
 *   where each one lands to itself.
 * - Answers position questions: each chapter's start and the displayed page
 *   as `ChapterPosition`s (point CFIs, ordered by epub.js's own compare,
 *   which includes reading order, or by the displayed document where that
 *   compare mixes text and element steps; a file's start and end are their
 *   own kinds), handed to the policy with their comparison; and whether a
 *   position renders on the displayed page, at either edge.
 *
 * Browser-only: epub.js is imported dynamically, never at module scope.
 */

import type { Book, EpubCFI } from "epubjs";

import {
  chapterOnScreen,
  ebookChapterId,
  ebookChapters,
  planTargetRepair,
  repairTargets,
  shapeToc,
  stepChapter,
} from "#/lib/ebook-chapters";
import type {
  BookPaths,
  ChapterOnScreen,
  ChapterStep,
  ComparePositions,
  DisplayedPage,
  EbookChapter,
  EbookChapterId,
  FoundAnchors,
  RepairPlan,
  TargetResolution,
  TocEntry,
  TocNode,
} from "#/lib/ebook-chapters";

export type TocSource = "nav" | "ncx";

/** One TOC source's load: absent from the package, empty, unreadable, or
 * its entries. */
export type TocLoad =
  | { status: "absent" }
  | { status: "empty"; path: string }
  | { status: "failed"; path: string; error: string }
  | { status: "loaded"; path: string; nodes: Array<TocNode> };

/** Detached load of one spine item's document, by its href; null when it
 * cannot be read. */
export type SectionLoader = (spineHref: string) => Promise<Document | null>;

export interface ChapterTargets {
  entries: Array<TocEntry>;
  externals: number;
  plan: RepairPlan;
  found: FoundAnchors;
  resolutions: Array<TargetResolution>;
}

/** An index into epub.js's reading order (its spine). Never the alignment's
 * `spineIndex`, which numbers a different list. */
export type EpubSpineIndex = number & { readonly __epubSpineIndex: true };

/** A place in the book, in reading order: a point CFI, or the start of a
 * spine item (a chapter target with no anchor), or its end (a page that
 * shows the last of its file). */
export type ChapterPosition =
  | { kind: "file-start"; spine: EpubSpineIndex }
  | { kind: "point"; cfi: string }
  | { kind: "file-end"; spine: EpubSpineIndex };

// epubjs's Spine type hides its sections; only the members used here.
interface SpineItemLike {
  href: string;
  /** What book.load() takes for a detached fetch. */
  url: string;
  index: EpubSpineIndex;
  /** The spine step every CFI into this item starts with. */
  cfiBase: string;
}

function spineItems(book: Book): Array<SpineItemLike> {
  return (book.spine as unknown as { spineItems: Array<SpineItemLike> })
    .spineItems;
}

function tocPath(book: Book, source: TocSource): string | null {
  // Typed string; epub.js sets false when the package names none.
  const path = (
    source === "nav" ? book.packaging.navPath : book.packaging.ncxPath
  ) as string | false | undefined;
  return path || null;
}

/** The source epub.js itself reads: the nav when the package names one. */
export function epubjsTocSource(book: Book): TocSource | null {
  if (tocPath(book, "nav")) return "nav";
  if (tocPath(book, "ncx")) return "ncx";
  return null;
}

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  const text = (error as { message?: unknown } | null)?.message;
  return typeof text === "string" ? text : String(error);
}

function isDocument(value: unknown): value is Document {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Node).nodeType === 9 /* Node.DOCUMENT_NODE */
  );
}

interface NavItemLike {
  href?: string | null;
  label?: string | null;
  subitems?: Array<NavItemLike>;
}

function toNodes(items: Array<NavItemLike>): Array<TocNode> {
  return items.map((item) => ({
    label: (item.label ?? "").replace(/\s+/g, " ").trim(),
    target: item.href ?? "",
    children: toNodes(item.subitems ?? []),
  }));
}

/** Load one TOC source as epub.js would: `book.load` of its package path,
 * parsed by epub.js's `Navigation`. */
export async function loadToc(book: Book, source: TocSource): Promise<TocLoad> {
  const path = tocPath(book, source);
  if (!path) return { status: "absent" };
  let document: unknown;
  try {
    document = await book.load(path);
  } catch (error) {
    return { status: "failed", path, error: message(error) };
  }
  if (!isDocument(document)) {
    return { status: "failed", path, error: "not a document" };
  }
  const { default: Navigation } = await import("epubjs/src/navigation");
  let items: Array<NavItemLike>;
  try {
    items = new Navigation(document).toc;
  } catch (error) {
    return { status: "failed", path, error: message(error) };
  }
  if (items.length === 0) {
    return document.getElementsByTagName("parsererror").length > 0
      ? { status: "failed", path, error: "parse error" }
      : { status: "empty", path };
  }
  return { status: "loaded", path, nodes: toNodes(items) };
}

/** The TOC file and spine hrefs, as the policy takes them. */
export function bookPaths(book: Book, path: string): BookPaths {
  return { tocPath: path, spine: spineItems(book).map((item) => item.href) };
}

/**
 * Coerce a book.load() response into a Document. epub.js parses archived
 * content by file extension before returning (xhtml -> XHTML, html/htm ->
 * HTML); only an unrecognized extension arrives as a raw string, parsed here
 * by the same rule, defaulting to XHTML.
 */
function documentFromResponse(
  response: unknown,
  href: string,
): Document | null {
  if (isDocument(response)) return response;
  if (typeof response !== "string") return null;
  const extension = href.split(".").pop()?.toLowerCase();
  const mimeType =
    extension === "html" || extension === "htm"
      ? "text/html"
      : "application/xhtml+xml";
  try {
    return new DOMParser().parseFromString(response, mimeType);
  } catch {
    return null;
  }
}

/** Detached loads straight from the archive (`book.load(section.url)`),
 * leaving the Section untouched; one load per file. */
export function detachedSectionLoader(book: Book): SectionLoader {
  const cache = new Map<string, Promise<Document | null>>();
  return (spineHref) => {
    let pending = cache.get(spineHref);
    if (!pending) {
      const section = spineItems(book).find((item) => item.href === spineHref);
      pending = section
        ? book.load(section.url).then(
            (response) => documentFromResponse(response, section.href),
            () => null,
          )
        : Promise.resolve(null);
      cache.set(spineHref, pending);
    }
    return pending;
  };
}

/** Load each file and look up its anchors (element ids, as epub.js does on
 * display); a file that does not load is left out. */
export async function findAnchors(
  checks: RepairPlan["anchorChecks"],
  load: SectionLoader,
): Promise<FoundAnchors> {
  const found = new Map<string, Set<string>>();
  for (const [spineHref, anchors] of checks) {
    const document = await load(spineHref);
    if (!document) continue;
    const present = new Set<string>();
    for (const anchor of anchors) {
      if (document.getElementById(anchor)) present.add(anchor);
    }
    found.set(spineHref, present);
  }
  return found;
}

/** Shape the TOC, try every candidate, and resolve each ebook chapter. */
export async function checkChapterTargets(
  nodes: ReadonlyArray<TocNode>,
  paths: BookPaths,
  load: SectionLoader,
): Promise<ChapterTargets> {
  const { entries, externals } = shapeToc(nodes);
  const plan = planTargetRepair(entries, paths);
  const found = await findAnchors(plan.anchorChecks, load);
  return {
    entries,
    externals,
    plan,
    found,
    resolutions: repairTargets(plan, found),
  };
}

/** Diagnostics: characters of text before a target in its file (0 = the
 * file start), whitespace collapsed; null when it cannot be measured. */
export async function textOffset(
  spineHref: string,
  anchor: string | null,
  load: SectionLoader,
): Promise<number | null> {
  if (anchor === null) return 0;
  const document = await load(spineHref);
  const element = document?.getElementById(anchor);
  if (!document || !element) return null;
  // An XML-parsed document may have no `body` despite its typing.
  const root = document.querySelector("body") ?? document.documentElement;
  try {
    const range = document.createRange();
    range.setStart(root, 0);
    range.setEndBefore(element);
    return range.toString().replace(/\s+/g, " ").trimStart().length;
  } catch {
    return null;
  }
}

/** Where epub.js lands for a spine item and an anchor (an element id, as
 * written in the document): what `rendition.display` takes. */
export function displayTarget(spineHref: string, anchor: string | null) {
  return anchor === null ? spineHref : `${spineHref}#${anchor}`;
}

/** Whether a spine item's file loads and, when an anchor is named, holds
 * it, on a detached load. */
export async function targetExists(
  spineHref: string,
  anchor: string | null,
  load: SectionLoader,
): Promise<boolean> {
  const document = await load(spineHref);
  return (
    document !== null &&
    (anchor === null || document.getElementById(anchor) !== null)
  );
}

/** Where epub.js's own display of a chapter target leads today:
 * `book.spine.get` on the target as written, its fragment looked up
 * literally as an element id. A diagnostic for the lab, never a candidate. */
export interface EpubjsReading {
  /** The spine item, as epub.js writes its href; null when none. */
  spineHref: string | null;
  /** The fragment as written; null when there is none. */
  anchor: string | null;
  /** Whether the file loads and holds the anchor. */
  holds: boolean;
}

export async function epubjsReading(
  book: Book,
  target: string,
  load: SectionLoader,
): Promise<EpubjsReading> {
  // Typed as always a Section; null when nothing matches.
  const section = book.spine.get(target) as { href: string } | null;
  const hash = target.indexOf("#");
  const fragment = hash === -1 ? "" : target.slice(hash + 1);
  const anchor = fragment === "" ? null : fragment;
  if (!section) return { spineHref: null, anchor, holds: false };
  return {
    spineHref: section.href,
    anchor,
    holds: await targetExists(section.href, anchor, load),
  };
}

/** The parts of epub.js's displayed location (`relocated`,
 * `currentLocation()`) that bound the page. */
export interface DisplayedLocation {
  start?: { cfi?: string };
  end?: {
    cfi?: string;
    index?: number;
    /** Page numbers within the end's spine item. */
    displayed?: { page?: number; total?: number };
  };
}

type EpubCFIClass = typeof EpubCFI;

const RANK: Record<ChapterPosition["kind"], number> = {
  "file-start": 0,
  point: 1,
  "file-end": 2,
};

/** One step of a parsed CFI: an element or a text node, and its index
 * among its parent's children of that kind. */
export interface CfiStep {
  type: "element" | "text";
  index: number;
}

/** Whether epub.js's compare of two CFI paths is meaningless: where they
 * first part, one steps to an element and the other to a text node. epub.js
 * numbers elements and text nodes separately and compares those numbers
 * anyway, so an inline anchor can sort before the text that precedes it. */
export function stepsMixed(
  a: ReadonlyArray<CfiStep>,
  b: ReadonlyArray<CfiStep>,
): boolean {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (!x || !y) return false;
    if (x.type !== y.type) return true;
    if (x.index !== y.index) return false;
  }
  return false;
}

interface ParsedCfi {
  spinePos: number;
  range: boolean;
  path: { steps: Array<CfiStep> };
  start?: { steps: Array<CfiStep> };
}

/** A spine item's document to order positions in; null when none is at
 * hand. */
export type PositionDocument = (spine: EpubSpineIndex) => Document | null;

/**
 * Reading order of positions: epub.js's CFI compare for two points; by
 * spine item otherwise, a file's start before every point in it and its
 * end after them. Where epub.js's compare mixes text and element steps (in
 * one spine item), the two points are ordered in `documentFor`'s document;
 * without one, epub.js's answer stands.
 */
export function comparePositions(
  Cfi: EpubCFIClass,
  documentFor: PositionDocument = () => null,
): ComparePositions<ChapterPosition> {
  const comparator = new Cfi();
  const parsed = new Map<string, ParsedCfi>();
  const parse = (cfi: string) => {
    let found = parsed.get(cfi);
    if (!found) {
      found = new Cfi(cfi) as unknown as ParsedCfi;
      parsed.set(cfi, found);
    }
    return found;
  };
  const steps = (cfi: ParsedCfi) =>
    cfi.range && cfi.start
      ? cfi.path.steps.concat(cfi.start.steps)
      : cfi.path.steps;
  const spineOf = (position: ChapterPosition) =>
    position.kind === "point" ? parse(position.cfi).spinePos : position.spine;
  const rank = (position: ChapterPosition) => RANK[position.kind];
  const inDocument = (a: string, b: string, spine: number): number | null => {
    const document = documentFor(spine as EpubSpineIndex);
    if (!document) return null;
    try {
      // Typed as a Range; null when the CFI misses.
      const x = new Cfi(a).toRange(document) as Range | null;
      const y = new Cfi(b).toRange(document) as Range | null;
      if (!x || !y) return null;
      return x.compareBoundaryPoints(x.START_TO_START, y);
    } catch {
      return null;
    }
  };
  return (a, b) => {
    if (a.kind === "point" && b.kind === "point") {
      const order = comparator.compare(a.cfi, b.cfi);
      const x = parse(a.cfi);
      const y = parse(b.cfi);
      if (x.spinePos !== y.spinePos || !stepsMixed(steps(x), steps(y))) {
        return order;
      }
      return inDocument(a.cfi, b.cfi, x.spinePos) ?? order;
    }
    return spineOf(a) - spineOf(b) || rank(a) - rank(b);
  };
}

/** Everything displayed, a two-page spread included; null when epub.js
 * gives no bounds. epub.js maps a page's end to its last text, so a page
 * that shows the last of its file ends at the file's end instead: an
 * anchored image or empty heading after that text is on it too. */
export function displayedPage(
  location: DisplayedLocation | null | undefined,
): DisplayedPage<ChapterPosition> | null {
  const start = location?.start?.cfi;
  const end = location?.end;
  if (!start || !end?.cfi) return null;
  const page = end.displayed?.page;
  const total = end.displayed?.total;
  const lastOfFile =
    end.index !== undefined &&
    page !== undefined &&
    total !== undefined &&
    page >= total;
  return {
    start: { kind: "point", cfi: start },
    end: lastOfFile
      ? { kind: "file-end", spine: end.index as EpubSpineIndex }
      : { kind: "point", cfi: end.cfi },
  };
}

/** What is displayed now, for visibility questions. */
export interface RenderedPage {
  /** A spine item's document as displayed now; null when it is not. */
  document: (spine: EpubSpineIndex) => Document | null;
  /** The visible part of the ebook panel (a two-page spread included), in
   * the host page's coordinates; null when unknown. */
  viewport: () => PageRect | null;
}

export interface PageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Rounding slack for rendered coordinates, in CSS pixels. */
const EDGE_PX = 1;

/**
 * Whether a rendered point shows on the page: its frame-relative position,
 * moved by the frame's own place in the host page, falls inside the
 * viewport. A point on the viewport's right edge starts the next page.
 */
export function pointOnPage(
  point: { left: number; top: number },
  frame: { left: number; top: number },
  viewport: PageRect,
): boolean {
  const x = frame.left + point.left;
  const y = frame.top + point.top;
  return (
    x >= viewport.left - EDGE_PX &&
    x < viewport.right - EDGE_PX &&
    y >= viewport.top - EDGE_PX &&
    y < viewport.bottom
  );
}

/** Where a position renders in its frame: the first box of its element, or
 * of the character at it; a file's start is the frame's own origin. Null
 * when it renders nothing (hidden) or cannot be found. */
function renderedPoint(
  document: Document,
  position: ChapterPosition,
  Cfi: EpubCFIClass,
): { left: number; top: number } | null {
  if (position.kind === "file-start") return { left: 0, top: 0 };
  if (position.kind !== "point") return null;
  try {
    // Typed as a Range; null when the CFI misses.
    const at = new Cfi(position.cfi).toRange(document) as Range | null;
    if (!at) return null;
    const range = document.createRange();
    const node = at.startContainer;
    if (node.nodeType === node.TEXT_NODE) {
      const length = (node as Text).length;
      if (at.startOffset >= length) return null;
      range.setStart(node, at.startOffset);
      range.setEnd(node, at.startOffset + 1);
    } else {
      // Around the element, not its own box: WebKit misreports element
      // boxes in columns (as epub.js notes for its own lookups).
      range.selectNode(node);
    }
    const box = range.getClientRects()[0];
    return box ? { left: box.left, top: box.top } : null;
  } catch {
    return null;
  }
}

/**
 * Whether a position is visible on the displayed page: between its mapped
 * bounds, or rendered on the page beyond them. epub.js maps a page's bounds
 * to its first and last text, so a heading or file start just before the
 * first word, and an empty anchor or an image after the last, show on the
 * page though they lie outside the bounds; an opener image before the first
 * word may instead sit on the page before. Where each one renders decides.
 */
function visibleOnPage(
  page: DisplayedPage<ChapterPosition>,
  compare: ComparePositions<ChapterPosition>,
  rendered: RenderedPage,
  Cfi: EpubCFIClass,
): (position: ChapterPosition) => boolean {
  return (position) => {
    if (
      compare(position, page.start) >= 0 &&
      compare(position, page.end) <= 0
    ) {
      return true;
    }
    const spine = (
      position.kind === "point"
        ? new Cfi(position.cfi).spinePos
        : position.spine
    ) as EpubSpineIndex;
    const document = rendered.document(spine);
    const viewport = rendered.viewport();
    const frame = document?.defaultView?.frameElement;
    if (!document || !viewport || !frame) return false;
    const point = renderedPoint(document, position, Cfi);
    return (
      point !== null &&
      pointOnPage(point, frame.getBoundingClientRect(), viewport)
    );
  };
}

/** Where a resolved target starts: its anchor element as a point CFI, built
 * on the detached load the anchor check used; null when it cannot be. */
async function targetPosition(
  book: Book,
  spineHref: string,
  anchor: string | null,
  load: SectionLoader,
  Cfi: EpubCFIClass,
): Promise<ChapterPosition | null> {
  const section = spineItems(book).find((item) => item.href === spineHref);
  if (!section) return null;
  if (anchor === null) return { kind: "file-start", spine: section.index };
  const element = (await load(spineHref))?.getElementById(anchor);
  if (!element) return null;
  try {
    return {
      kind: "point",
      cfi: new Cfi(element, section.cfiBase).toString(),
    };
  } catch {
    return null;
  }
}

/** An open book's ebook chapters, as the ebook panel uses them. */
export interface EbookChapterSet {
  chapters: ReadonlyArray<EbookChapter>;
  /** What `rendition.display` takes to land on a chapter; null when it is
   * broken or unknown. */
  displayTarget: (id: EbookChapterId) => string | null;
  /** The ebook chapter on screen for a displayed location. */
  onScreen: (
    location: DisplayedLocation | null | undefined,
    rendered: RenderedPage,
  ) => ChapterOnScreen;
  /** Where `«` (-1) or `»` (+1) lands from a displayed location. */
  step: (
    direction: -1 | 1,
    location: DisplayedLocation | null | undefined,
    rendered: RenderedPage,
  ) => ChapterStep;
}

export const NO_EBOOK_CHAPTERS: EbookChapterSet = {
  chapters: [],
  displayTarget: () => null,
  onScreen: (location) =>
    displayedPage(location)
      ? { kind: "placeholder" }
      : { kind: "unknown-page" },
  step: (_direction, location) =>
    displayedPage(location) ? { kind: "none" } : { kind: "unknown-page" },
};

/** Where one navigable ebook chapter lands, and where it starts in reading
 * order: kept together, so a chapter that can be picked is also tracked and
 * stepped to. */
interface ChapterRecord {
  target: string;
  start: ChapterPosition;
}

/**
 * The ebook chapters of an open book (its spine loaded): the TOC source
 * epub.js reads, shaped and repaired, files and anchors checked on detached
 * loads. Never waits on epub.js's own navigation promise; a TOC that is
 * absent, empty or unreadable gives no chapters. A resolved chapter whose
 * start cannot be placed in reading order is listed as broken.
 */
export async function loadEbookChapters(book: Book): Promise<EbookChapterSet> {
  const source = epubjsTocSource(book);
  if (!source) return NO_EBOOK_CHAPTERS;
  const toc = await loadToc(book, source);
  if (toc.status !== "loaded") return NO_EBOOK_CHAPTERS;
  const load = detachedSectionLoader(book);
  const { entries, resolutions } = await checkChapterTargets(
    toc.nodes,
    bookPaths(book, toc.path),
    load,
  );
  const { EpubCFI: Cfi } = await import("epubjs");
  const records = new Map<EbookChapterId, ChapterRecord>();
  await Promise.all(
    resolutions.map(async (resolution, i) => {
      if (resolution.kind === "broken") return;
      const start = await targetPosition(
        book,
        resolution.spineHref,
        resolution.anchor,
        load,
        Cfi,
      );
      if (start === null) {
        console.warn("[chapters] no reading-order position; listed broken", {
          label: entries[i]?.label,
          spineHref: resolution.spineHref,
          anchor: resolution.anchor,
        });
        return;
      }
      records.set(ebookChapterId(i), {
        target: displayTarget(resolution.spineHref, resolution.anchor),
        start,
      });
    }),
  );
  const chapters = ebookChapters(entries, resolutions).map((chapter) =>
    records.has(chapter.id) ? chapter : { ...chapter, broken: true },
  );
  const starts = entries.map(
    (_, i) => records.get(ebookChapterId(i))?.start ?? null,
  );
  const compare = (rendered: RenderedPage) =>
    comparePositions(Cfi, rendered.document);
  return {
    chapters,
    displayTarget: (id) => records.get(id)?.target ?? null,
    onScreen: (location, rendered) =>
      chapterOnScreen(
        entries,
        starts,
        displayedPage(location),
        compare(rendered),
      ),
    step: (direction, location, rendered) => {
      const page = displayedPage(location);
      const order = compare(rendered);
      return stepChapter(
        direction,
        entries,
        starts,
        page,
        order,
        page ? visibleOnPage(page, order, rendered, Cfi) : () => false,
      );
    },
  };
}
