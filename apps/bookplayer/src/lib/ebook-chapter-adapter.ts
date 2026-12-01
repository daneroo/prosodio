/**
 * Chapter adapter: the epub.js-facing half of the ebook chapter code; the
 * ebook chapters policy (ebook-chapters.ts) is the other, pure half.
 *
 * - Loads the nav and the NCX independently, each through epub.js's own
 *   `Navigation` parser and `book.load` (the archive epub.js reads), so the
 *   TOC is the one the player sees. epub.js itself loads only one source
 *   (`navPath || ncxPath`), and a failed load leaves its navigation promise
 *   pending; loading here never waits on it.
 * - Checks the policy's candidates: spine items from the spine, anchors on
 *   detached section loads grouped by file. Never `Section.load()`, which
 *   mutates the Section the rendition displays from and has wedged its
 *   display queue.
 *
 * - Gives the ebook panel its ebook chapters (`loadEbookChapters`) and keeps
 *   where each one lands to itself.
 * - Answers position questions: each chapter's start and the displayed page
 *   as `ChapterPosition`s (point CFIs, ordered by epub.js's own compare,
 *   which includes reading order; a file's start and end are their own
 *   kinds), handed to the policy with their comparison; and whether a
 *   position is visible on the displayed page, leading edge included.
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

/** Anchors are element ids, looked up as epub.js does on display. */
export async function findAnchors(
  checks: RepairPlan["anchorChecks"],
  load: SectionLoader,
): Promise<FoundAnchors> {
  const found = new Map<string, Set<string>>();
  for (const [spineHref, anchors] of checks) {
    const document = await load(spineHref);
    const present = new Set<string>();
    if (document) {
      for (const anchor of anchors) {
        if (document.getElementById(anchor)) present.add(anchor);
      }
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

/** Whether an anchor exists in a spine item, on a detached load. */
export async function anchorExists(
  spineHref: string,
  anchor: string,
  load: SectionLoader,
): Promise<boolean> {
  const found = await findAnchors(
    new Map([[spineHref, new Set([anchor])]]),
    load,
  );
  return found.get(spineHref)?.has(anchor) ?? false;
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

/** Reading order of positions: epub.js's CFI compare for two points; by
 * spine item otherwise, a file's start before every point in it and its
 * end after them. */
function comparePositions(
  Cfi: EpubCFIClass,
): ComparePositions<ChapterPosition> {
  const comparator = new Cfi();
  const spineOf = (position: ChapterPosition) =>
    position.kind === "point" ? new Cfi(position.cfi).spinePos : position.spine;
  const rank = (position: ChapterPosition) => RANK[position.kind];
  return (a, b) => {
    if (a.kind === "point" && b.kind === "point") {
      return comparator.compare(a.cfi, b.cfi);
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

/** A spine item's document as displayed now; null when it is not. */
export type RenderedDocument = (spine: EpubSpineIndex) => Document | null;

/** Whether nothing visible lies between a position and the page's mapped
 * start in the displayed document: no text, since epub.js maps a page's
 * start to its first non-blank text node. */
function blankBefore(
  document: Document,
  position: ChapterPosition,
  pageStartCfi: string,
  Cfi: EpubCFIClass,
): boolean {
  try {
    // Typed as a Range; null when the CFI misses.
    const end = new Cfi(pageStartCfi).toRange(document) as Range | null;
    if (!end) return false;
    const range = document.createRange();
    if (position.kind === "file-start") {
      // An XML-parsed document may have no `body` despite its typing.
      range.setStart(
        document.querySelector("body") ?? document.documentElement,
        0,
      );
    } else if (position.kind === "point") {
      const at = new Cfi(position.cfi).toRange(document) as Range | null;
      if (!at) return false;
      range.setStart(at.startContainer, at.startOffset);
    } else {
      return false;
    }
    range.setEnd(end.startContainer, end.startOffset);
    return range.toString().trim() === "";
  } catch {
    return false;
  }
}

/**
 * Whether a position is visible on the displayed page: between its bounds,
 * or at its leading edge. A page's mapped start is its first word, which
 * can come after the heading or the file start that begins it; those count
 * as visible when nothing visible lies between.
 */
function visibleOnPage(
  page: DisplayedPage<ChapterPosition>,
  compare: ComparePositions<ChapterPosition>,
  rendered: RenderedDocument,
  Cfi: EpubCFIClass,
): (position: ChapterPosition) => boolean {
  const start = page.start;
  const startSpine =
    start.kind === "point" ? new Cfi(start.cfi).spinePos : start.spine;
  return (position) => {
    if (compare(position, page.end) > 0) return false;
    if (compare(position, start) >= 0) return true;
    if (start.kind !== "point") return false;
    const spine =
      position.kind === "point"
        ? new Cfi(position.cfi).spinePos
        : position.spine;
    if (spine !== startSpine) return false;
    const document = rendered(spine as EpubSpineIndex);
    return document !== null && blankBefore(document, position, start.cfi, Cfi);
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
  onScreen: (location: DisplayedLocation | null | undefined) => ChapterOnScreen;
  /** Where `«` (-1) or `»` (+1) lands from a displayed location. */
  step: (
    direction: -1 | 1,
    location: DisplayedLocation | null | undefined,
    rendered: RenderedDocument,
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

/**
 * The ebook chapters of an open book (its spine loaded): the TOC source
 * epub.js reads, shaped and repaired, anchors checked on detached loads.
 * Never waits on epub.js's own navigation promise; a TOC that is absent,
 * empty or unreadable gives no chapters.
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
  const targets = new Map<EbookChapterId, string>();
  const starts = await Promise.all(
    resolutions.map((resolution, i) => {
      if (resolution.kind === "broken") return null;
      targets.set(
        ebookChapterId(i),
        displayTarget(resolution.spineHref, resolution.anchor),
      );
      return targetPosition(
        book,
        resolution.spineHref,
        resolution.anchor,
        load,
        Cfi,
      );
    }),
  );
  const compare = comparePositions(Cfi);
  return {
    chapters: ebookChapters(entries, resolutions),
    displayTarget: (id) => targets.get(id) ?? null,
    onScreen: (location) =>
      chapterOnScreen(entries, starts, displayedPage(location), compare),
    step: (direction, location, rendered) => {
      const page = displayedPage(location);
      return stepChapter(
        direction,
        entries,
        starts,
        page,
        compare,
        page ? visibleOnPage(page, compare, rendered, Cfi) : () => false,
      );
    },
  };
}
