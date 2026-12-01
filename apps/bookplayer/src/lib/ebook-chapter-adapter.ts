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
 *
 * Browser-only: epub.js is imported dynamically, never at module scope.
 */
import type { Book } from "epubjs";

import {
  ebookChapterId,
  ebookChapters,
  planTargetRepair,
  repairTargets,
  shapeToc,
} from "#/lib/ebook-chapters";
import type {
  BookPaths,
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

// epubjs's Spine type hides its sections; only the members used here.
interface SpineItemLike {
  href: string;
  /** What book.load() takes for a detached fetch. */
  url: string;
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

/** An open book's ebook chapters, as the ebook panel uses them. */
export interface EbookChapterSet {
  chapters: ReadonlyArray<EbookChapter>;
  /** What `rendition.display` takes to land on a chapter; null when it is
   * broken or unknown. */
  displayTarget: (id: EbookChapterId) => string | null;
}

export const NO_EBOOK_CHAPTERS: EbookChapterSet = {
  chapters: [],
  displayTarget: () => null,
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
  const { entries, resolutions } = await checkChapterTargets(
    toc.nodes,
    bookPaths(book, toc.path),
    detachedSectionLoader(book),
  );
  const targets = new Map<EbookChapterId, string>();
  resolutions.forEach((resolution, i) => {
    if (resolution.kind === "broken") return;
    targets.set(
      ebookChapterId(i),
      displayTarget(resolution.spineHref, resolution.anchor),
    );
  });
  return {
    chapters: ebookChapters(entries, resolutions),
    displayTarget: (id) => targets.get(id) ?? null,
  };
}
