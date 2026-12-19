/**
 * epub.js reader. Owns the whole epubjs lifecycle (dynamic client-only
 * import) and pushes state up through callbacks; the player view owns the
 * chrome. Lessons encoded from the experiment record:
 * - load lifecycle keyed to epubUrl only — relocation must never re-open
 * - range CFIs are passed intact to both display and highlight; their common
 *   ancestor alone is not the range's start point
 * - only the outer container clips; epub.js internal scroll math is left
 *   alone, or highlights land off-screen
 * - on resize, the active search target is re-displayed so a reflow cannot
 *   lose the match (the desktop-to-mobile bug from visual review)
 */
import { useEffect, useRef, useState } from "react";

import type {
  DomTokenLocator,
  SectionParityResult,
  SegPath,
} from "@prosodio/align/browser";
import {
  checkSectionParity,
  diagnoseRangeFromDomPath,
  normalizeText,
} from "@prosodio/align/browser";
import type { Book, Contents, Rendition } from "epubjs";

import {
  NO_EBOOK_CHAPTERS,
  detachedSectionLoader,
  displayTarget,
  loadEbookChapters,
  targetExists,
} from "#/lib/ebook-chapter-adapter";
import type {
  DisplayedLocation,
  EbookChapterSet,
  RenderedPage,
} from "#/lib/ebook-chapter-adapter";
import { NO_CHAPTER_SNAPSHOT } from "#/lib/ebook-chapters";
import type {
  EbookChapterId,
  EbookChapterSnapshot,
} from "#/lib/ebook-chapters";
import { neutralizeScripts } from "#/lib/epub-sanitize";
import { createLatestWins } from "#/lib/latest-wins";
import {
  NO_TAP,
  NO_WHEEL_STREAM,
  isPinchZoomed,
  resolveTouchEnd,
  stepWheelSwipe,
  wheelPixels,
} from "#/lib/page-swipe";
import type { PageDirection } from "#/lib/page-swipe";
import { resolveTextLink } from "#/lib/text-link";
import { markHighlight, setWordTrailCopyCount } from "#/lib/perf-meter-runtime";
import { READER_THEME_ATTR, READER_THEME_KEY } from "#/lib/reader-theme";
import {
  TRAIL_PERSISTENCE_KEY,
  parseStoredTrailPersistence,
} from "#/lib/trail-persistence";

/** Three-state reading surface (plan T1, design §6 decision 1): `default` is
 * the book's own CSS with nothing injected; `light`/`dark` layer proven
 * colors + the reading font as `!important` overrides. Not per-book — a
 * reader preference, not a book property (design §6 decision 3). */
export type ThemeName = "default" | "light" | "dark";

/** The three reading faces Daniel is living with for a few days (plan T2,
 * design §6 decision 2 REVISED): no clear winner on-device, so all three
 * system faces ship as a real toolbar preference instead of collapsing to
 * one. Literata dropped — the only non-system face, not worth the woff2 +
 * reflow gap for the candidate he rated lowest. */
export type FontName = "iowan" | "charter" | "georgia";

export interface SearchResult {
  cfi: string;
  excerpt: string;
}

export interface SearchState {
  query: string;
  searching: boolean;
  results: Array<SearchResult>;
  activeIndex: number | null;
}

/** A single EPUB token's native DOM address (plan D7/P2): resolved directly
 * to a Range in the loaded section, no text re-projection. */
export interface EpubTokenLocate {
  spineHref: string;
  segPaths: Array<SegPath>;
  segTextLen: Array<number>;
  loc: DomTokenLocator;
  /** The token's raw source text, for the parity guard (see `locate`). */
  expectedRaw: string;
}

export type LocateResult =
  | { ok: true; cfi: string }
  // A newer locate overtook this one: it owns the screen, the highlight and
  // the error report. Callers ignore this result.
  | { ok: true; superseded: true }
  | {
      ok: false;
      reason:
        | "reader-not-ready"
        | "section-not-found"
        | "section-load-failed"
        | "section-document-missing"
        | "section-parity-failed"
        | "range-path-failed"
        | "text-mismatch"
        | "cfi-generation-failed"
        | "unexpected-error";
      locator: EpubTokenLocate;
      details?: unknown;
    };

/** Whether `‹` (back) and `›` (forward) have a page to turn to. */
export interface PageTurns {
  back: boolean;
  forward: boolean;
}

export const NO_PAGE_TURNS: PageTurns = { back: false, forward: false };

export interface ReaderController {
  /** Whether a page turn that way has a page to go to, from the displayed
   * page; false when the page is unknown. Asked at the press, before the
   * turn is accepted. */
  canTurnPage: (direction: -1 | 1) => boolean;
  prev: () => void;
  next: () => void;
  /** Display a target as epub.js takes it (a link in the text). */
  goTo: (href: string) => void;
  /** Land on an ebook chapter; nothing when it is broken or unknown. */
  goToChapter: (id: EbookChapterId) => void;
  /** Whether `«` (-1) or `»` (+1) has a destination from the displayed
   * page: false when the page is unknown or a step is still landing. Asked
   * at the press, before the step is accepted. */
  canStepChapter: (direction: -1 | 1) => boolean;
  /** `«` (-1) or `»` (+1) from the displayed page; nothing when
   * `canStepChapter` says no. */
  stepChapter: (direction: -1 | 1) => void;
  search: (query: string) => Promise<void>;
  gotoResult: (index: number) => void;
  clearSearch: () => void;
  /**
   * Resolve a captured DOM path locator to a Range in the loaded section and
   * highlight it (the alignment link/"show in book" join, plan D7). Returns
   * a structured failure — no highlight, no fallback — when the path doesn't
   * resolve or the resolved text doesn't match `expectedRaw` (parser-parity
   * guard: the browser's parsed section DOM must structurally match the
   * server's extraction-time jsdom parse).
   *
   * Display discipline: displays go through a latest-wins scheduler (at most
   * one in flight; rapid locates while linked collapse to the newest target), and a
   * target already on-screen skips display entirely (highlight only). A
   * locate whose display was superseded by a newer one still resolves
   * `ok: true` — the newer locate owns the screen; that is the link working,
   * not a failure. Requests are ordered from entry: a locate overtaken by a
   * later one never displays, highlights or reports a failure, and resolves
   * `{ ok: true, superseded: true }`.
   */
  locate: (locator: EpubTokenLocate) => Promise<LocateResult>;
  /**
   * Switch the reading theme (design §6 decision 5). Does all four things
   * atomically so they can never drift apart: selects the epub.js theme
   * (`themes.select`), repaints the wrapper `<div>` (React state — the
   * wrapper's background is app-side and outside anything `rendition.themes`
   * can reach, design §4), persists the choice globally, and reports it via
   * `onThemeChange`. Redisplays the current position through the existing
   * `displayScheduler` afterward (design §6 decision 6) so a font/color swap
   * can't leave stale pagination or lose the reading position.
   */
  setTheme: (name: ThemeName) => void;
  /**
   * Switch the reading font (plan T2, mirrors `setTheme` exactly): updates
   * React state, persists globally, reports via `onFontChange`, and
   * redisplays the current position — same four-things-atomically shape as
   * `setTheme`, same reasoning (design §6 decision 6).
   *
   * The one place this differs from `setTheme`: whether the change is
   * actually INJECTED depends on the current theme. The stack travels as
   * the `--reader-font` custom property, set with `themes.override` —
   * override state is global and independent of `themes.select`, re-applied
   * to every future content load by its own content hook regardless of
   * which theme is selected. Left unguarded, a font choice made once would
   * leak into `default` forever, breaking the "book default is genuinely
   * unstyled" guarantee (design §3, §6 decision 1). So the property is only
   * ever set while `light`/`dark` is selected; under `default` the standing
   * override is actively cleared instead. See `applyFont` below.
   */
  setFont: (name: FontName) => void;
  /** Set the trail persistence in ms (0: no word trail): applies it to the
   * word trail, persists it globally and reports it via
   * `onTrailPersistenceChange`. Takes effect on the next word change. */
  setTrailPersistence: (ms: number) => void;
}

export const EMPTY_SEARCH: SearchState = {
  query: "",
  searching: false,
  results: [],
  activeIndex: null,
};

/** A DOM point reported by a double-click in the reader (plan
 * player-sync-core S4): the section's epub.js href plus a text-node/offset.
 * The node belongs to the section's CAPTURE-PARSE (detached) document, NOT
 * the rendered iframe: the rendered view is about:srcdoc and thus always
 * text/html-parsed, while segPaths come from the capture parse (XML for
 * .xhtml), so the click point is bridged across that divergence via CFI
 * (rendered point -> CFI -> range in the detached document). Deliberately
 * artifact-agnostic — EpubReader knows nothing about spines/tokens; the
 * player view maps this to a seek target via `seekTargetForBookPoint`
 * (player-sync.ts), same division of labor as `locate`. */
export interface WordActivatePoint {
  sectionHref: string;
  node: Node;
  offset: number;
}

interface EpubReaderProps {
  bookId: string;
  epubUrl: string;
  onController: (controller: ReaderController | null) => void;
  /** The open book's ebook chapters (TOC preorder) and the one on screen,
   * always together: first once their anchors are checked, after the first
   * display; then whenever the chapter on screen changes; empty when the
   * reader closes. */
  onChapterSnapshot: (snapshot: EbookChapterSnapshot) => void;
  /** Whether `‹` and `›` have a page to go to: on every relocation, none
   * while the page is unknown, none when the reader closes. */
  onPageTurns?: (turns: PageTurns) => void;
  onSearchState: (state: SearchState) => void;
  onError: (message: string) => void;
  /** Reverse-sync gesture (plan S4): dblclick in the reader reports the
   * clicked word's DOM point. Optional — omit to disable the listener
   * entirely (e.g. when the book has no alignment to map against). */
  onWordActivate?: (point: WordActivatePoint) => void;
  /** Fired once on init (with the localStorage-derived initial theme) and
   * again on every `ReaderController.setTheme` call — mirrors how `onChapterSnapshot`
   * reports state the toolbar needs to render (design §6 decision 5).
   * Optional: T1 wires the model, T2 wires the toolbar control that consumes
   * this. */
  onThemeChange?: (name: ThemeName) => void;
  /** Same shape as `onThemeChange`, for the font preference (plan T2): fired
   * once on init and again on every `ReaderController.setFont` call. */
  onFontChange?: (name: FontName) => void;
  /** Same shape again, for the trail persistence in ms. */
  onTrailPersistenceChange?: (ms: number) => void;
  /** A link in the book's text was clicked. epub.js no longer displays it:
   * the reader reports its display target (for `ReaderController.goTo`), or
   * null when its file or its anchor doesn't exist, and the player view
   * decides. Links leaving the book (web, mail) stay with the browser. */
  onTextLink?: (target: string | null) => void;
  /** A key pressed while focus is inside the EPUB's frame, whose events
   * never reach the host page's own listeners. */
  onFrameKeyDown?: (event: KeyboardEvent) => void;
  /** A mouse press or touch inside the EPUB's frame, which the host page's
   * own listeners never see. */
  onFramePointerDown?: () => void;
  /** A sideways swipe over the ebook panel (one finger on a touchscreen, two
   * on a trackpad) asks for one page turn; the player view decides. */
  onSwipe?: (direction: PageDirection) => void;
}

/**
 * Resolve the DOM point a dblclick (or double-tap, plan T3) landed on,
 * inside one section's content window (plan S4): dblclick natively selects
 * the clicked word, so prefer the selection's start point; fall back to
 * `caretRangeFromPoint` for browsers/cases where the selection didn't land
 * on a text node (e.g. the click missed text, or the caller is the touch
 * path below, which never produces a selection at all). Null means there's
 * nothing resolvable to report.
 *
 * Takes raw coordinates rather than a `MouseEvent` (plan T3) specifically so
 * the touch path can feed tap coordinates through this SAME machinery
 * instead of growing parallel coordinate-resolution logic — `dblclick` and
 * double-tap both bottom out here.
 *
 * `caretRangeFromPoint` only (no `caretPositionFromPoint` companion): that
 * matches what this function already did for the desktop `dblclick` path
 * pre-T3 (Safari/Chrome only, no Firefox fallback) — T3 doesn't widen that
 * gap, it just gives touch the same coverage desktop already had.
 */
function resolveDblClickPoint(
  win: Window,
  clientX: number,
  clientY: number,
): { node: Node; offset: number } | null {
  const selection = win.getSelection();
  if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
    const range = selection.getRangeAt(0);
    if (range.startContainer.nodeType === range.startContainer.TEXT_NODE) {
      return { node: range.startContainer, offset: range.startOffset };
    }
  }
  const doc = win.document;
  if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (
      range &&
      range.startContainer.nodeType === range.startContainer.TEXT_NODE
    ) {
      return { node: range.startContainer, offset: range.startOffset };
    }
  }
  return null;
}

const MAX_RESULTS = 100;

/** Longest a chapter step waits for epub.js to report its landing page
 * once its display settled (epub.js reports a frame later). */
const STEP_LANDING_MS = 1000;

function cfiKey(bookId: string): string {
  return `bookplayer:${bookId}:cfi`;
}

// Global, not per-book (design §6 decision 3): a reading-face/theme
// preference is a property of the reader, not the book — unlike CFI
// position, which is inherently book-scoped. The key itself lives in
// lib/reader-theme.ts because the pre-hydration script in __root.tsx reads
// the same storage before this module ever loads.
function themeKey(): string {
  return READER_THEME_KEY;
}

/** Highlight pill shape, as fractions of each rect's height: side padding,
 *  vertical padding and corner radius. The height is the unit rather than em
 *  because the rect is available here and the word's font size is not. */
const HL_PAD_X = 0.14;
const HL_PAD_Y = 0;
const HL_RADIUS = 0.19;

/** The highlight classes whose rects get the pill shape. */
const PILL_RECTS =
  "g.bp-align-hl rect:not([data-pill]), g.bp-search-hl rect:not([data-pill])";

/** Grow and round every highlight rect marks-pane has drawn that isn't a
 *  pill yet; `data-pill` marks it so it is never grown twice. They sit in an
 *  SVG overlay, so this never moves the book's text. Called from a
 *  MutationObserver: marks-pane redraws rects from scratch (a new highlight,
 *  a resize, browser zoom), and the observer runs before the next paint. */
function padHighlights(container: HTMLElement): void {
  for (const rect of container.querySelectorAll(PILL_RECTS)) {
    const n = (name: string) => Number(rect.getAttribute(name));
    const height = n("height");
    const padX = HL_PAD_X * height;
    const padY = HL_PAD_Y * height;
    rect.setAttribute("x", String(n("x") - padX));
    rect.setAttribute("y", String(n("y") - padY));
    rect.setAttribute("width", String(n("width") + 2 * padX));
    rect.setAttribute("height", String(height + 2 * padY));
    rect.setAttribute("rx", String(HL_RADIUS * height));
    rect.setAttribute("data-pill", "");
  }
}

/** Class of the fading copies a word highlight leaves behind (the word
 *  trail); styles.css fades them over `--trail-persistence`. */
const WORD_TRAIL_CLASS = "bp-word-trail";

/** Synchronous localStorage read for the trail persistence `useState` lazy
 * initializer, same shape as `readStoredTheme`. */
function readStoredTrailPersistence(): number {
  try {
    return parseStoredTrailPersistence(
      localStorage.getItem(TRAIL_PERSISTENCE_KEY),
    );
  } catch {
    return parseStoredTrailPersistence(null);
  }
}

export const THEME_NAMES: ReadonlyArray<ThemeName> = [
  "default",
  "light",
  "dark",
];

/** Synchronous localStorage read for the `useState` lazy initializer (design
 * §4): must run before first paint so a dark preference never flashes white.
 * Any unrecognized/missing value falls back to "default" (today's book-CSS
 * baseline minus the old forced slate/cyan, see design §3). */
function readStoredTheme(): ThemeName {
  try {
    const stored = localStorage.getItem(themeKey());
    if (stored && (THEME_NAMES as ReadonlyArray<string>).includes(stored)) {
      return stored as ThemeName;
    }
  } catch {
    /* storage blocked — fall through to the default */
  }
  return "default";
}

// Global, not per-book (same reasoning as themeKey above): a reading-face
// preference is a property of the reader, not the book.
function fontKey(): string {
  return "bookplayer:reader-font";
}

export const FONT_NAMES: ReadonlyArray<FontName> = [
  "iowan",
  "charter",
  "georgia",
];

/** Synchronous localStorage read for the font `useState` lazy initializer,
 * same shape as `readStoredTheme` — no first-paint flash concern here (a
 * font only affects iframe content, design §6 decision 3), read lazily
 * anyway for symmetry with the theme preference. */
function readStoredFont(): FontName {
  try {
    const stored = localStorage.getItem(fontKey());
    if (stored && (FONT_NAMES as ReadonlyArray<string>).includes(stored)) {
      return stored as FontName;
    }
  } catch {
    /* storage blocked — fall through to the default */
  }
  return "iowan";
}

// Shipping cycle (plan T2, design §6 decision 2 REVISED): three system
// faces, Iowan -> Charter -> Georgia. Iowan is Daniel's stated preference
// (from Apple Books) and a genuine system face on both his reading devices
// (macOS + iOS); Charter and Georgia are also bundled on those platforms —
// no webfont, no font-load reflow gap (design §2, §7) for any of the three.
// Literata dropped: the only non-system face, so keeping it in the cycle
// would mean shipping a woff2 + OFL attribution and carrying the reflow gap,
// for the candidate Daniel rated lowest ("a bit too spread out").
const FONT_STACKS: Record<FontName, string> = {
  iowan: '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif',
  charter: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, serif',
  georgia: 'Georgia, "Nimbus Roman No9 L", serif',
};

// Carries the chosen stack into the content document (see `applyFont`);
// `fontRule` reads it on every element so book rules can't outrank it.
const READER_FONT_PROPERTY = "--reader-font";

/** The light/dark font rule, scoped to the theme's body class like the
 * colors. Every element, not just body: an inherited font loses to any book
 * rule on the element itself. pre/code/kbd/samp/tt (and their descendants)
 * keep the book's own styling — not `revert` to UA monospace (Readium CSS's
 * pattern): publishers use <samp>/<code> as styling hooks for headings,
 * captions and TOC entries (e.g. The Prime Number Conspiracy: 591 <samp>). */
function fontRule(themeClass: string): Record<string, Record<string, string>> {
  const scope = `body.${themeClass}`;
  return {
    [`${scope}, ${scope} :not(pre, code, kbd, samp, tt, pre *, code *)`]: {
      "font-family": `var(${READER_FONT_PROPERTY}) !important`,
    },
  };
}

/** The light/dark color rule, same reasoning as `fontRule`: the body color
 * alone loses to any book rule on the element itself (e.g. Keynes' General
 * Theory sets `color: black` on its paragraph classes, unreadable on dark).
 * Every non-link element inherits instead, so the body color flows down and
 * link descendants take the link color. Backgrounds go transparent with it,
 * or a book's light boxes (#eee asides, white table cells: 187 of 664 corpus
 * books) would hold light text on dark. Readium CSS's pattern:
 * https://github.com/readium/readium-css/blob/develop/css/src/modules/user-settings-submodules/ReadiumCSS-customColors_pref.css
 * Word/search highlights are SVG overlays outside the content document, so
 * this can't reach them. */
function colorRule(themeClass: string): Record<string, Record<string, string>> {
  return {
    [`body.${themeClass} *:not(a)`]: { color: "inherit !important" },
    [`body.${themeClass} *`]: { "background-color": "transparent !important" },
  };
}

// Toolbar display label per face (plan T2): the user is on an iPad with no
// tooltip, so the toolbar button must show the current pick as visible text.
export const FONT_LABELS: Record<FontName, string> = {
  iowan: "Iowan",
  charter: "Charter",
  georgia: "Georgia",
};

export function EpubReader({
  bookId,
  epubUrl,
  onController,
  onChapterSnapshot,
  onPageTurns,
  onSearchState,
  onError,
  onWordActivate,
  onThemeChange,
  onFontChange,
  onTrailPersistenceChange,
  onTextLink,
  onFrameKeyDown,
  onFramePointerDown,
  onSwipe,
}: EpubReaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({
    onController,
    onChapterSnapshot,
    onPageTurns,
    onSearchState,
    onError,
    onWordActivate,
    onThemeChange,
    onFontChange,
    onTrailPersistenceChange,
    onTextLink,
    onFrameKeyDown,
    onFramePointerDown,
    onSwipe,
  });
  callbacksRef.current = {
    onController,
    onChapterSnapshot,
    onPageTurns,
    onSearchState,
    onError,
    onWordActivate,
    onThemeChange,
    onFontChange,
    onTrailPersistenceChange,
    onTextLink,
    onFrameKeyDown,
    onFramePointerDown,
    onSwipe,
  };
  const bookIdRef = useRef(bookId);
  bookIdRef.current = bookId;

  // Lazy initializer (design §4): runs synchronously on first render, before
  // anything paints, so the wrapper `<div>`'s className below is already
  // correct on the very first frame — a dark preference never flashes white.
  // `themeRef` hands this same value into the imperative init() effect
  // (mirrors `bookIdRef` above) so the effect doesn't re-read localStorage.
  const [theme, setThemeState] = useState<ThemeName>(() => readStoredTheme());
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Lazy initializer, same shape as theme's (no first-paint flash concern
  // for a font — it only reaches iframe content, design §6 decision 3).
  // `fontRef` lets `setTheme` read the current font choice when it decides
  // whether to (re)inject or clear the override (see `applyFont`).
  const [font, setFontState] = useState<FontName>(() => readStoredFont());
  const fontRef = useRef(font);
  fontRef.current = font;

  // Lazy initializer, same shape as font's. The ref lets `leaveWordTrail`
  // read the current value without re-running the reader's lifecycle.
  const [trailPersistenceMs, setTrailPersistenceMs] = useState(() =>
    readStoredTrailPersistence(),
  );
  const trailPersistenceMsRef = useRef(trailPersistenceMs);
  trailPersistenceMsRef.current = trailPersistenceMs;

  // Set from an effect rather than rendered as a style: the server cannot
  // read the stored value, and a hydration mismatch would keep its default.
  useEffect(() => {
    containerRef.current?.style.setProperty(
      "--trail-persistence",
      `${trailPersistenceMs}ms`,
    );
  }, [trailPersistenceMs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let destroyed = false;
    setWordTrailCopyCount(
      () => container.querySelectorAll(`g.${WORD_TRAIL_CLASS}`).length,
    );
    // Listeners each frame's document carries, keyed by that document, with
    // the frame they hang on. epub.js's default manager clears its views
    // without firing `hooks.unloaded`, so a frame is disposed once it leaves
    // the container (seen by the observer below) and all are on close.
    const frameListeners = new Map<
      Document,
      { frame: Element | null; dispose: () => void }
    >();
    const disposeFrame = (document: Document) => {
      frameListeners.get(document)?.dispose();
      frameListeners.delete(document);
    };
    const disposeDetachedFrames = () => {
      for (const [document, { frame }] of frameListeners) {
        if (!frame || !container.contains(frame)) disposeFrame(document);
      }
    };
    // Highlight pills: re-shape whatever rects marks-pane (re)draws. The
    // same mutations show a frame leaving.
    const pillObserver = new MutationObserver(() => {
      padHighlights(container);
      disposeDetachedFrames();
    });
    pillObserver.observe(container, { childList: true, subtree: true });
    // Accessor keeps control-flow narrowing honest across awaits/closures.
    const alive = () => !destroyed;
    // Trackpad swipes: one wheel stream, whether it lands on the panel's
    // margins (this container) or on the text (a frame document, whose
    // events never reach this container), turns one page. Times come from
    // this window's clock: a frame's event timeStamps count from its own
    // load. Non-passive, since cancelling is the point: Chrome and Safari
    // treat document-level wheel listeners as passive unless told otherwise.
    let wheelStream = NO_WHEEL_STREAM;
    const handleWheel = (event: WheelEvent) => {
      const pagePx = container.clientWidth;
      const step = stepWheelSwipe(wheelStream, {
        timeMs: performance.now(),
        dx: wheelPixels(event.deltaX, event.deltaMode, pagePx),
        dy: wheelPixels(event.deltaY, event.deltaMode, pagePx),
        ctrlKey: event.ctrlKey,
      });
      wheelStream = step.state;
      if (step.cancel && event.cancelable) event.preventDefault();
      if (step.turn !== null) callbacksRef.current.onSwipe?.(step.turn);
    };
    container.addEventListener("wheel", handleWheel, { passive: false });
    // The viewport's scale at rest is not always 1 (iPad Safari reports
    // 1.25), so pinch-zoom is judged against the smallest scale seen in this
    // reader, whichever frame saw it: a frame replaced while zoomed in must
    // not take the zoomed scale for rest.
    let restingScale = Number.POSITIVE_INFINITY;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    // Refs the controller closes over.
    const searchState: { current: SearchState } = { current: EMPTY_SEARCH };
    const activeHighlight: { cfi: string | null } = { cfi: null };
    // Order of locate requests, numbered at entry. A locate that a later one
    // has overtaken must not display, highlight or report anything: the
    // later request owns the screen (e.g. a follow-mode transcript click
    // that then unlinks must not be pulled back by an older link locate).
    let latestLocate = 0;
    // Order of link clicks in the text, numbered at the click. A click
    // whose anchor check finishes after a newer click or a newer ebook
    // navigation is dropped: the newer one owns the screen.
    let latestNavigation = 0;
    // Every ebook navigation command supersedes what is still pending: a
    // locate (it must not pull the page back) and a link click's check.
    const supersedePending = () => {
      latestLocate++;
      latestNavigation++;
    };
    // The ebook chapters and where each lands, once their anchors are
    // checked; none until then.
    let chapterSet: EbookChapterSet = NO_EBOOK_CHAPTERS;
    // What was last published, and the latest displayed page it is
    // computed from (kept so the anchor checks finishing can recompute).
    let chapterSnapshot: EbookChapterSnapshot = NO_CHAPTER_SNAPSHOT;
    let latestLocation: DisplayedLocation | null = null;
    const publishChapters = (snapshot: EbookChapterSnapshot) => {
      chapterSnapshot = snapshot;
      callbacksRef.current.onChapterSnapshot(snapshot);
    };
    // What is displayed now: each spine item's document, and the panel's
    // visible rectangle (where chapter starts render decides whether they
    // show on the page).
    const renderedPage: RenderedPage = {
      document: (spine) => {
        try {
          const contents = (
            rendition as unknown as {
              getContents: () => Array<{
                sectionIndex?: number;
                document?: Document;
              }>;
            } | null
          )?.getContents();
          return (
            contents?.find((c) => c.sectionIndex === spine)?.document ?? null
          );
        } catch {
          return null;
        }
      },
      viewport: () => container.getBoundingClientRect(),
    };
    // A chapter step is landing: until the page it lands on is reported,
    // the displayed page is stale, so a second press would pick the same
    // destination; it is not accepted.
    let stepLanding = false;
    let latestStep = 0;
    const stepDestination = (direction: -1 | 1) => {
      if (stepLanding) return null;
      const step = chapterSet.step(direction, latestLocation, renderedPage);
      return step.kind === "chapter" ? step.id : null;
    };
    // The chapter on screen and where « and » lead, from the latest page;
    // an unknown page keeps the chapter shown, with nowhere to step.
    const chapterPlace = () => {
      const onScreen = chapterSet.onScreen(latestLocation, renderedPage);
      return {
        onScreenId:
          onScreen.kind === "unknown-page"
            ? chapterSnapshot.onScreenId
            : onScreen.kind === "chapter"
              ? onScreen.id
              : null,
        canStep: {
          back: stepDestination(-1) !== null,
          forward: stepDestination(1) !== null,
        },
      };
    };
    // Only a change is published.
    const updateChapterOnScreen = () => {
      const place = chapterPlace();
      const shown = chapterSnapshot;
      if (
        place.onScreenId === shown.onScreenId &&
        place.canStep.back === shown.canStep.back &&
        place.canStep.forward === shown.canStep.forward
      ) {
        return;
      }
      publishChapters({ ...shown, ...place });
    };
    // ‹ and ›, from the latest page: epub.js marks the book's first and last
    // pages; an unknown page turns nowhere.
    const pageTurnsFrom = (
      location:
        | (DisplayedLocation & {
            atStart?: boolean;
            atEnd?: boolean;
          })
        | null,
    ): PageTurns =>
      location?.start?.cfi && location.end?.cfi
        ? { back: location.atStart !== true, forward: location.atEnd !== true }
        : NO_PAGE_TURNS;
    let pageTurns = NO_PAGE_TURNS;
    const publishPageTurns = (turns: PageTurns) => {
      if (
        turns.back === pageTurns.back &&
        turns.forward === pageTurns.forward
      ) {
        return;
      }
      pageTurns = turns;
      callbacksRef.current.onPageTurns?.(turns);
    };
    // Ebook navigation that displays a target goes through the same
    // latest-wins scheduler as locate (declared below), so no two displays
    // overlap and the newest wins.
    const navigateTo = (target: string) => {
      supersedePending();
      resumeTarget.cfi = null;
      return displayScheduler(target);
    };
    const displayChapter = (id: EbookChapterId) => {
      const target = chapterSet.displayTarget(id);
      if (!target) return Promise.resolve();
      return navigateTo(target).then(
        () => undefined,
        () => {
          /* a display that fails leaves the page where it was */
        },
      );
    };
    // The reflow-preservation target: set when a search result is the last
    // navigation intent, cleared once the user navigates elsewhere.
    const resumeTarget: { cfi: string | null } = { cfi: null };
    // Small LRU of loaded section documents, keyed by href: while linked,
    // word transitions re-locate repeatedly within the same section, and re-loading
    // (parse + traverse) per token would be wasteful.
    const SECTION_CACHE_SIZE = 2;
    const sectionCache = new Map<string, Document>();
    // Section-level parity result (design D6), cached alongside the section
    // document itself: computed once per href, evicted together with its
    // sectionCache entry so a re-loaded section always gets a fresh check.
    const parityCache = new Map<string, SectionParityResult>();
    // All link/locate-driven displays go through ONE latest-wins scheduler:
    // overlapping rendition.display() calls wedge epub.js's internal queue
    // (observed: locate promises that never settle while the link fires 2-3
    // locates/sec, reader frozen). At most one display in flight; queued
    // displays collapse to the newest; a wedged display self-heals on
    // timeout. User-paced navigation (prev/next/goTo/gotoResult/search) is
    // rare and stays direct.
    const displayScheduler = createLatestWins<string>((cfi) =>
      rendition ? rendition.display(cfi) : Promise.resolve(),
    );
    // Shared by theme switches and the dev-only font cycle (design §6
    // decision 6): `themes.select`/`themes.font` inject CSS into already-
    // rendered content but never repaginate — a theme/font change alone can
    // clip text or (for a webfont) never even notice the swap, since epub.js's
    // font-load-listener repagination hook is commented out upstream (design
    // §2). Redisplaying the current position through the existing
    // latest-wins scheduler fixes both, and keeps the reading position (no
    // scroll-to-top surprise) — same mechanism already used to re-show
    // `resumeTarget.cfi` after a container resize, below.
    const redisplayCurrentPosition = () => {
      if (!rendition) return;
      try {
        const location = rendition.currentLocation() as unknown as
          { start?: { cfi?: string } } | undefined;
        const cfi = location?.start?.cfi;
        if (!cfi) return;
        void displayScheduler(cfi).catch(() => {
          /* display is best-effort here; the theme/font change already applied */
        });
      } catch {
        /* currentLocation can throw early in the lifecycle; nothing to redisplay */
      }
    };
    // Keeps book-default honest (plan T2, `ReaderController.setFont` doc
    // above): `themes.override` state is global, independent of
    // `themes.select`, and re-applied to every future content load
    // regardless of which theme is current (themes.js:22,145-150,232-240).
    // So `--reader-font` is only ever set while `light`/`dark` is selected;
    // switching TO `default` actively clears the standing override instead
    // of leaving it to leak through. `removeOverride` exists at runtime
    // (themes.js:218) but isn't in epubjs's .d.ts, hence the cast.
    //
    // Why a custom property and not `themes.font()`: that sets an inline
    // `font-family !important` on <body> (contents.js:251-255), which
    // children only INHERIT — and any book rule naming the element directly
    // beats an inherited value, `!important` or not. PRH's 1873 sets
    // `font-family: serif` on `.p` and 66 other classes, so the cycle never
    // reached its paragraphs. The themes' `fontRule` reads the property on
    // every element instead.
    const applyFont = (themeName: ThemeName, fontName: FontName) => {
      if (!rendition) return;
      if (themeName === "default") {
        (
          rendition.themes as unknown as {
            removeOverride: (name: string) => void;
          }
        ).removeOverride(READER_FONT_PROPERTY);
      } else {
        rendition.themes.override(READER_FONT_PROPERTY, FONT_STACKS[fontName]);
      }
    };
    const cacheSection = (href: string, document: Document) => {
      sectionCache.delete(href);
      sectionCache.set(href, document);
      if (sectionCache.size > SECTION_CACHE_SIZE) {
        const oldest = sectionCache.keys().next().value;
        if (oldest !== undefined) {
          sectionCache.delete(oldest);
          parityCache.delete(oldest);
        }
      }
    };

    // DETACHED section load, shared by locate and the dblclick bridge:
    // fetch + parse the section content WITHOUT mutating the shared Section
    // object. section.load() sets section.document/contents and fires
    // content hooks on the SAME Section instance rendition.display() loads
    // internally; that contention wedges epub.js's display queue (observed:
    // locate loads a section, a link display of that section tears down
    // the old view and hangs forever, poisoning every later display).
    // book.load(section.url) goes straight to the archive/request layer and
    // leaves the Section untouched. Results cache in the sectionCache LRU,
    // keyed by section.href.
    type DetachedSectionLoad =
      | { ok: true; document: Document }
      | {
          ok: false;
          reason:
            | "reader-not-ready"
            | "section-load-failed"
            | "section-document-missing";
          error?: unknown;
        };
    const loadDetachedSection = async (
      section: SpineItemLike,
    ): Promise<DetachedSectionLoad> => {
      const cached = sectionCache.get(section.href);
      if (cached) return { ok: true, document: cached };
      if (!book) return { ok: false, reason: "reader-not-ready" };
      let response: unknown;
      try {
        response = await book.load(section.url);
      } catch (error) {
        return { ok: false, reason: "section-load-failed", error };
      }
      if (!alive()) return { ok: false, reason: "reader-not-ready" };
      const document = documentFromSectionResponse(response, section.href);
      if (!document) {
        return { ok: false, reason: "section-document-missing" };
      }
      cacheSection(section.href, document);
      return { ok: true, document };
    };

    const pushSearch = (next: SearchState) => {
      searchState.current = next;
      callbacksRef.current.onSearchState(next);
    };

    // The word trail: before epub.js drops the outgoing word highlight, a
    // copy of it stays in the same SVG overlay and CSS fades it out over the
    // trail persistence; the copy removes itself when its fade ends, so
    // epub.js only ever holds the one word highlight. Depends on marks-pane
    // drawing each highlight as a <g class=…> of <rect>s. The rects already
    // carry `data-pill`, so the copy keeps its pill shape and the pill
    // observer leaves it alone.
    const leaveWordTrail = () => {
      if (trailPersistenceMsRef.current <= 0) return;
      for (const g of container.querySelectorAll("g.bp-align-hl")) {
        const copy = g.cloneNode(true) as SVGGElement;
        copy.classList.replace("bp-align-hl", WORD_TRAIL_CLASS);
        copy.addEventListener("animationend", () => copy.remove(), {
          once: true,
        });
        g.after(copy);
      }
    };
    // marks-pane redraws only its own marks on a reflow, so copies would
    // linger at stale positions.
    const clearWordTrail = () => {
      for (const copy of container.querySelectorAll(`g.${WORD_TRAIL_CLASS}`)) {
        copy.remove();
      }
    };

    const removeHighlight = () => {
      if (!rendition || !activeHighlight.cfi) return;
      try {
        rendition.annotations.remove(activeHighlight.cfi, "highlight");
      } catch {
        /* annotation may already be gone */
      }
      activeHighlight.cfi = null;
    };

    const gotoResult = (index: number) => {
      const result = searchState.current.results[index];
      if (!rendition || !result) return;
      removeHighlight();
      supersedePending();
      resumeTarget.cfi = result.cfi;
      void displayScheduler(result.cfi).then((outcome) => {
        if (outcome === "superseded" || !alive() || !rendition) return;
        try {
          rendition.annotations.highlight(
            result.cfi,
            {},
            undefined,
            "bp-search-hl",
          );
          activeHighlight.cfi = result.cfi;
        } catch {
          /* highlight is best-effort; navigation already happened */
        }
      });
      pushSearch({ ...searchState.current, activeIndex: index });
    };

    const init = async () => {
      try {
        const { default: ePub, EpubCFI } = await import("epubjs");
        if (!alive()) return;

        // Visible fast path for locate: is `cfi` already within the
        // displayed [start, end] range? EpubCFI.compare treats a range CFI
        // as its start point, which is exactly the containment we want (a
        // token whose start is on-screen is on-screen). Defensive: early in
        // the lifecycle currentLocation() can be undefined/empty or a
        // pending promise — every unknown answers "not visible" so the
        // caller just displays normally.
        const isCfiDisplayed = (cfi: string): boolean => {
          if (!rendition) return false;
          try {
            const location = rendition.currentLocation() as unknown as
              { start?: { cfi?: string }; end?: { cfi?: string } } | undefined;
            const startCfi = location?.start?.cfi;
            const endCfi = location?.end?.cfi;
            if (!startCfi || !endCfi) return false;
            const comparator = new EpubCFI();
            return (
              comparator.compare(cfi, startCfi) >= 0 &&
              comparator.compare(cfi, endCfi) <= 0
            );
          } catch {
            return false;
          }
        };

        book = ePub(epubUrl, { openAs: "epub" });
        rendition = book.renderTo(container, {
          width: "100%",
          height: "100%",
          flow: "paginated",
          spread: "auto",
          // Required for ANY event listener on the content document to fire
          // in Safari/iPadOS — WebKit bug 218086: events in a same-origin
          // sandboxed iframe are blocked from parent-bound listeners unless
          // `allow-scripts` is present. epub.js sets
          // sandbox="allow-same-origin" and adds allow-scripts only for this
          // flag (iframe.js:93-97), so without it not just OUR dblclick/touch
          // handlers are dead on iPad but epub.js's own event forwarding too
          // (contents.js:895 binds identically). Observed on Daniel's iPad:
          // zero content-document events of any kind, while the host document
          // saw everything.
          //
          // The sandbox bit is all-or-nothing — WebKit gates our listeners
          // and the BOOK's own scripts behind the same flag, so this alone
          // would reverse the standing "keep EPUB script execution
          // sandboxed" decision (bookplayer-ebook-renderer ticket).
          //
          // DECISION (Daniel, 2026-08-19): that reversal is permitted ONLY
          // to make events work, never to let book scripts run. Since the
          // flag can't express that, the serialize hook below enforces it
          // instead — every EPUB script is neutralized before the content
          // ever reaches the iframe, so allow-scripts buys event delivery
          // and nothing else.
          allowScriptedContent: true,
        });

        // Enforces the decision above, at the one point that runs BEFORE the
        // content becomes the iframe's srcdoc (section.js:109 triggers this
        // on the serialized string; book.js:686 uses the same hook for URL
        // substitution). Rules and reasoning live with the transform, which
        // is unit-tested — see lib/epub-sanitize.ts.
        book.spine.hooks.serialize.register(
          (output: string, section: { output?: string }) => {
            section.output = neutralizeScripts(output);
          },
        );

        // Three-state theme model (plan T1, design §6 decision 1): `default`
        // has NO rules — book CSS fully governs, replacing the old always-on
        // forced slate/cyan. `light` is that old forced palette (proven
        // legible), `dark` is a new inverted palette matching the app
        // chrome's own bg-slate-900 (design §7). `register`, not `override`,
        // so `default` genuinely injects zero CSS. `select` (below) swaps
        // between them; only `select` changes what's on the page, so book
        // default stays byte-for-byte the book's own stylesheet.
        // Selectors are CLASS-SCOPED (`body.light`, `body.dark`), and that is
        // load-bearing, not cosmetic. epub.js `themes.select()` only ADDS the
        // new theme's rules — `add()` writes into a per-key <style> node
        // (`contents._getStylesheetNode`) that is never removed, so the
        // previous theme's CSS stays in the document forever. With unscoped
        // `body {}` selectors, dark's `background` survived a switch to light
        // (which sets no background) and to default (which sets nothing at
        // all), so the page stayed dark until a fresh section load happened to
        // inject only the current theme. What makes switching work is the
        // class `select()` toggles on body (`removeClass(prev)`/
        // `addClass(name)`) — scoping to it renders the stale stylesheets
        // inert. `default` keeps zero rules and gets no class, so book default
        // stays genuinely un-injected.
        //
        // `light` therefore states its background explicitly rather than
        // relying on the book's own: it must be able to win against whatever
        // the book sets, exactly as `dark` does.
        rendition.themes.register({
          default: {},
          light: {
            "body.light": {
              background: "#ffffff !important",
              color: "#1e293b !important",
            },
            "body.light a, body.light a:link, body.light a:visited": {
              color: "#0e7490 !important",
            },
            ...colorRule("light"),
            ...fontRule("light"),
          },
          dark: {
            "body.dark": {
              background: "#0f172a !important",
              color: "#e2e8f0 !important",
            },
            "body.dark a, body.dark a:link, body.dark a:visited": {
              color: "#22d3ee !important",
            },
            ...colorRule("dark"),
            ...fontRule("dark"),
          },
        });
        // The font STACK is intentionally NOT part of these rule objects
        // (only the `fontRule` that reads it): it's applied separately below
        // via `applyFont`, as a `--reader-font` override gated on the current
        // theme (see the doc on `ReaderController.setFont`) — that's the
        // only way to keep `default` genuinely un-injected while still
        // letting the font cycle independently of the theme cycle.
        //
        // themeRef/fontRef, not a fresh localStorage read (design §4): the
        // lazy `useState` initializers already read them once,
        // synchronously, before first paint — re-reading here would risk
        // racing a `setTheme`/`setFont` call that landed between mount and
        // this async init() resuming.
        rendition.themes.select(themeRef.current);
        applyFont(themeRef.current, fontRef.current);
        callbacksRef.current.onThemeChange?.(themeRef.current);
        callbacksRef.current.onFontChange?.(fontRef.current);
        callbacksRef.current.onTrailPersistenceChange?.(
          trailPersistenceMsRef.current,
        );

        rendition.on("resized", clearWordTrail);

        // epub.js forwards the frame's mouse presses and touches to the
        // rendition (passEvents); they never reach the host page, so each is
        // seen once. Keys get their own listener per frame (below): epub.js
        // forwards them from a passive listener, where preventDefault does
        // nothing.
        const framePointerDown = () =>
          callbacksRef.current.onFramePointerDown?.();
        rendition.on("mousedown", framePointerDown);
        rendition.on("touchstart", framePointerDown);

        rendition.on("relocated", (location: { start: { cfi: string } }) => {
          try {
            localStorage.setItem(cfiKey(bookIdRef.current), location.start.cfi);
          } catch {
            /* storage full/blocked — resume just won't work */
          }
          if (!alive()) return;
          latestLocation = location;
          stepLanding = false;
          publishPageTurns(pageTurnsFrom(location));
          updateChapterOnScreen();
        });

        // Reverse-sync gesture (plan S4, touch added T3): dblclick natively
        // selects the clicked word in the iframe content document; touch has
        // no `dblclick` at all (CONFIRMED dead on iPad, Daniel 2026-08-18 —
        // double-tap did nothing), so a same-shape double-tap detector runs
        // alongside it below. `hooks.content` fires once per section content
        // load with the Contents instance for that section; every listener
        // it adds is disposed with its frame (`frameListeners`).
        rendition.hooks.content.register((contents: Contents) => {
          // A frame that loads after the reader closed gets nothing.
          if (!alive()) return;
          // Hazard 2 (plan T3): Safari's double-tap-to-zoom competes for
          // this exact gesture. `touch-action: manipulation` on the content
          // document's root disables JUST the double-tap-to-zoom heuristic
          // (pan and pinch-zoom stay live) — the standard fix, and simpler/
          // more reliable than viewport-meta tricks (`user-scalable=no` is
          // widely ignored by modern Safari for accessibility). Applied
          // unconditionally, not gated by theme: it's a gesture fix, not a
          // reading-surface preference. Residual risk: touch-action doesn't
          // inherit through a descendant that sets its OWN more permissive
          // value, so if a book's CSS explicitly overrides touch-action on
          // some element, double-tap-zoom could still fire there — the
          // `preventDefault` on the detected second tap below is the
          // belt-and-suspenders backstop for that case.
          contents.document.documentElement.style.touchAction = "manipulation";
          contents.document.body.style.touchAction = "manipulation";

          // Shared by both gesture paths: resolve a DOM point (already
          // computed by either resolveDblClickPoint call site below) to a
          // WordActivatePoint via the CFI bridge and report it.
          const activatePoint = (
            point: { node: Node; offset: number } | null,
          ) => {
            const activateWord = callbacksRef.current.onWordActivate;
            if (!activateWord || !book || !point) {
              return;
            }
            // spineItems (below), not book.spine.get: its type honestly
            // reflects that an out-of-range sectionIndex has no entry.
            const section = spineItems(book)[contents.sectionIndex];
            if (!section) {
              return;
            }
            // CFI bridge (see WordActivatePoint): the rendered view is an
            // about:srcdoc iframe, ALWAYS HTML-parsed — even a .xhtml
            // section gets the HTML parser's whitespace handling (e.g. the
            // text node before <head> is dropped), so childNodes paths
            // computed against this document can never match the capture
            // parse's segPaths (systematic node-not-located). CFIs are how
            // epub.js itself crosses that divergence for forward highlights
            // (element-only even steps + merged text chunks are
            // whitespace-tolerant), so run the same bridge in reverse:
            // rendered click point -> CFI -> range in the DETACHED
            // capture-parse document -> capture-side node/offset.
            void (async () => {
              let bridged: { node: Node; offset: number } | null = null;
              try {
                const clickRange = contents.document.createRange();
                clickRange.setStart(point.node, point.offset);
                clickRange.collapse(true);
                const cfi = section.cfiFromRange(clickRange);
                const detached = await loadDetachedSection(section);
                if (detached.ok) {
                  // The .d.ts says toRange always returns a Range; the
                  // runtime hands back undefined when it can't resolve —
                  // same guard as the locate sweep.
                  const target = new EpubCFI(cfi).toRange(detached.document) as
                    Range | null | undefined;
                  if (target) {
                    bridged = {
                      node: target.startContainer,
                      offset: target.startOffset,
                    };
                  }
                }
              } catch {
                /* bridge is best-effort; fall through to the rendered point */
              }
              if (!alive()) return;
              // Fallback on any bridge failure: deliver the RENDERED-doc
              // point — downstream fails node-not-located and the player view's
              // notice still gives feedback (no silent dead clicks).
              activateWord({
                sectionHref: section.href,
                node: bridged?.node ?? point.node,
                offset: bridged?.offset ?? point.offset,
              });
            })();
          };

          // Hybrid-device guard: a touch-capable laptop can synthesize a
          // `dblclick` from the same physical gesture the touch handler
          // below already acted on. Set right before acting on a detected
          // double-tap, cleared either by the next `dblclick` (consuming
          // it) or by the timeout (so a stale flag can never suppress a
          // LATER, genuine mouse dblclick).
          let suppressNextDblClick = false;
          let suppressTimer: ReturnType<typeof setTimeout> | null = null;
          const armDblClickSuppression = () => {
            suppressNextDblClick = true;
            if (suppressTimer) clearTimeout(suppressTimer);
            suppressTimer = setTimeout(() => {
              suppressNextDblClick = false;
            }, 500);
          };

          const handleDblClick = (event: MouseEvent) => {
            if (suppressNextDblClick) {
              suppressNextDblClick = false;
              if (suppressTimer) clearTimeout(suppressTimer);
              return;
            }
            activatePoint(
              resolveDblClickPoint(
                contents.window,
                event.clientX,
                event.clientY,
              ),
            );
          };
          contents.document.addEventListener("dblclick", handleDblClick);

          // A key pressed in the frame never reaches the host page's own
          // listeners: handed over once, from a listener that may cancel it.
          const handleKeyDown = (event: KeyboardEvent) => {
            callbacksRef.current.onFrameKeyDown?.(event);
          };
          contents.document.addEventListener("keydown", handleKeyDown);

          // Links in the text: epub.js's own handler (an onclick per link)
          // displays the target directly and fails silently on a miss. A
          // capture listener on the document runs first and stops the click
          // there, so the link goes through the player view's ebook
          // navigation gate instead. A link whose file doesn't load, or
          // whose anchor exists nowhere in it, leads nowhere too (epub.js
          // would land silently at the file's start): checked on a detached
          // load, like the ebook chapters' targets.
          const handleLinkClick = (event: MouseEvent) => {
            const anchor = (event.target as Partial<Element> | null)?.closest?.(
              "a[href]",
            );
            const href = anchor?.getAttribute("href");
            const linkBook = book;
            if (href == null || !anchor || !linkBook) return;
            const link = resolveTextLink(
              href,
              contents.document.baseURI,
              spineItems(linkBook),
            );
            // Links leaving the book stay with the browser, out of epub.js's
            // reach: it would strip a protocol-relative link (`//host/…`)
            // down to its path and display a spine item by that name. Such
            // a link opens a new window, as epub.js's own absolute links do,
            // so the book's frame never navigates away.
            event.stopPropagation();
            if (link.kind === "external") {
              if (href.trim().startsWith("//")) {
                anchor.setAttribute("target", "_blank");
              }
              return;
            }
            event.preventDefault();
            const click = ++latestNavigation;
            const report = (target: string | null) => {
              if (alive() && click === latestNavigation) {
                callbacksRef.current.onTextLink?.(target);
              }
            };
            if (link.kind === "dead") {
              report(null);
              return;
            }
            targetExists(
              link.spineHref,
              link.anchor,
              detachedSectionLoader(linkBook),
            ).then(
              (exists) =>
                report(
                  exists ? displayTarget(link.spineHref, link.anchor) : null,
                ),
              () => report(null),
            );
          };
          contents.document.addEventListener("click", handleLinkClick, true);

          // Touch double-tap (plan T3): touch delivers no `dblclick`, so
          // detect the gesture by hand from raw touch events and feed the
          // resolved tap point through the SAME `resolveDblClickPoint` ->
          // `activatePoint` path `dblclick` uses above — no parallel
          // coordinate-resolution or CFI-bridging logic.
          // The same touch may instead be a one-finger swipe: a page turn
          // (page-swipe.ts tells them apart).
          let touchStart: { x: number; y: number; selection: string } | null =
            null;
          let taps = NO_TAP;
          const selectionText = () =>
            contents.window.getSelection()?.toString() ?? "";
          const handleTouchStart = (event: TouchEvent) => {
            restingScale = Math.min(
              restingScale,
              window.visualViewport?.scale ?? 1,
            );
            // Only a single touch counts toward a tap or a swipe — a second
            // simultaneous touch is a pinch, and forgets the pending tap.
            const touch = event.touches.item(0);
            if (event.touches.length === 1 && touch) {
              touchStart = {
                x: touch.clientX,
                y: touch.clientY,
                selection: selectionText(),
              };
            } else {
              touchStart = null;
              taps = NO_TAP;
            }
          };
          const handleTouchCancel = () => {
            touchStart = null;
            taps = NO_TAP;
          };
          const handleTouchEnd = (event: TouchEvent) => {
            const start = touchStart;
            touchStart = null;
            const end = event.changedTouches.item(0);
            if (!end) {
              taps = NO_TAP;
              return;
            }
            const step = resolveTouchEnd(taps, {
              timeMs: Date.now(),
              start,
              end: { x: end.clientX, y: end.clientY },
              oneFinger:
                event.changedTouches.length === 1 && event.touches.length === 0,
              selectionChanged:
                start !== null && selectionText() !== start.selection,
              zoomed: isPinchZoomed(
                window.visualViewport?.scale ?? 1,
                restingScale,
              ),
            });
            taps = step.state;
            if (step.gesture.kind === "swipe") {
              callbacksRef.current.onSwipe?.(step.gesture.direction);
            } else if (step.gesture.kind === "double-tap") {
              // preventDefault on the second tap's touchend is the primary
              // cancel for Safari's pending double-tap-to-zoom (hazard 2)
              // on any element the `touch-action` rule above didn't reach.
              event.preventDefault();
              armDblClickSuppression();
              activatePoint(
                resolveDblClickPoint(contents.window, end.clientX, end.clientY),
              );
            }
          };
          // touchend must be non-passive: the double-tap branch above calls
          // preventDefault to cancel Safari's zoom.
          contents.document.addEventListener("touchstart", handleTouchStart, {
            passive: true,
          });
          contents.document.addEventListener("touchend", handleTouchEnd, {
            passive: false,
          });
          contents.document.addEventListener("touchcancel", handleTouchCancel);
          contents.document.addEventListener("wheel", handleWheel, {
            passive: false,
          });

          const frameDocument = contents.document;
          frameListeners.set(frameDocument, {
            frame: contents.window.frameElement,
            dispose: () => {
              frameDocument.removeEventListener("dblclick", handleDblClick);
              frameDocument.removeEventListener("click", handleLinkClick, true);
              frameDocument.removeEventListener("keydown", handleKeyDown);
              frameDocument.removeEventListener("touchstart", handleTouchStart);
              frameDocument.removeEventListener("touchend", handleTouchEnd);
              frameDocument.removeEventListener(
                "touchcancel",
                handleTouchCancel,
              );
              frameDocument.removeEventListener("wheel", handleWheel);
              if (suppressTimer) clearTimeout(suppressTimer);
            },
          });
        });

        // Spine items exist once the book is opened (the same promise the
        // rendition queues its displays behind). Never `book.ready`: it also
        // waits on epub.js's own TOC load, which the ebook chapters don't
        // use and which a failed nav load leaves pending forever.
        await book.opened;
        if (!alive()) return;
        // epub.js reads `book.pageList` on every relocation, but sets it only
        // once its TOC loads: never, when that load fails, and every
        // relocation would then throw before reporting the page. An empty
        // page list stands in; epub.js replaces it if its TOC loads.
        if (!(book as { pageList?: unknown }).pageList) {
          const { default: PageList } = await import("epubjs/src/pagelist");
          if (!alive()) return;
          book.pageList = new PageList();
        }

        // Nothing user-critical may await a display from here on: an epub.js
        // display() can wedge (never settle — the same failure class the
        // latest-wins scheduler exists for), and the initial display used to
        // sit between opening and onController/ResizeObserver, leaving
        // the controller null forever when it wedged. Deliver those first;
        // the initial position is scheduled non-blocking below, and the
        // ebook chapters load after it.

        // Re-display the search target after container resizes settle, so a
        // reflow cannot lose the match the user just navigated to. Routed
        // through the same latest-wins scheduler as locate's display, so a
        // resize re-display can never overlap (and wedge) a link display.
        resizeObserver = new ResizeObserver(() => {
          if (resizeTimer) clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (!alive() || !rendition) return;
            // epub.js only re-measures on WINDOW resize (stage.js:152), so a
            // container-only resize — e.g. hiding the stacked transcript panel
            // on a phone — left pages laid out at the old height. resize()
            // with no args re-measures the container; it is a no-op when the
            // size is unchanged (manager resize, default/index.js:213).
            // The typings demand width/height; epub.js treats both as
            // optional (rendition.js:514) and only the no-arg call measures.
            (rendition.resize as (w?: number, h?: number) => void).call(
              rendition,
            );
            if (!resumeTarget.cfi) return;
            void displayScheduler(resumeTarget.cfi).catch(() => {
              /* display is best-effort here; a locate owns error reporting */
            });
          }, 150);
        });
        resizeObserver.observe(container);

        callbacksRef.current.onController({
          canTurnPage: (direction) =>
            direction < 0 ? pageTurns.back : pageTurns.forward,
          prev: () => {
            supersedePending();
            resumeTarget.cfi = null;
            void rendition?.prev();
          },
          next: () => {
            supersedePending();
            resumeTarget.cfi = null;
            void rendition?.next();
          },
          goTo: (href) => {
            void navigateTo(href).catch(() => {
              /* a display that fails leaves the page where it was */
            });
          },
          goToChapter: (id) => void displayChapter(id),
          canStepChapter: (direction) => stepDestination(direction) !== null,
          stepChapter: (direction) => {
            const id = stepDestination(direction);
            if (id === null) return;
            // Cleared by the relocation that reports the landing page; this
            // timer only covers a display that reports no relocation.
            stepLanding = true;
            const step = ++latestStep;
            void displayChapter(id).then(() => {
              setTimeout(() => {
                if (step === latestStep) stepLanding = false;
              }, STEP_LANDING_MS);
            });
          },
          clearSearch: () => {
            removeHighlight();
            resumeTarget.cfi = null;
            pushSearch(EMPTY_SEARCH);
          },
          gotoResult,
          locate: async (locator) => {
            const request = ++latestLocate;
            const overtaken = () => request !== latestLocate;
            const fail = (
              reason: Extract<LocateResult, { ok: false }>["reason"],
              details?: unknown,
              options?: { warn?: boolean },
            ): LocateResult => {
              if (overtaken()) return { ok: true, superseded: true };
              const result: LocateResult = {
                ok: false,
                reason,
                locator,
                details,
              };
              if (options?.warn ?? true) {
                console.warn("[EPUB locate failed]", result);
              }
              return result;
            };

            if (!book || !rendition) return fail("reader-not-ready");
            // Extraction hrefs and epub.js spine hrefs can differ by a base
            // dir prefix; match on either suffix.
            const section = spineItems(book).find(
              (item) =>
                item.href.endsWith(locator.spineHref) ||
                locator.spineHref.endsWith(item.href),
            );
            if (!section) {
              return fail("section-not-found", {
                requestedSpineHref: locator.spineHref,
                spineHrefs: spineItems(book).map((item) => item.href),
              });
            }

            // Detached load (never mutates shared Section state — see
            // loadDetachedSection above); LRU-cached by href.
            const loaded = await loadDetachedSection(section);
            if (overtaken()) return { ok: true, superseded: true };
            if (!loaded.ok) {
              return fail(loaded.reason, {
                sectionHref: section.href,
                error: loaded.error,
              });
            }
            const { document } = loaded;

            // Section parity gate (design D6): validate the whole segment
            // table once per section href before trusting any token locate in
            // it. Cached alongside the section document — a cache hit here
            // (including a cached failure) means this section was already
            // checked, so a failure warns only the first time it's computed.
            let parity = parityCache.get(section.href);
            let parityJustComputed = false;
            if (!parity) {
              parity = checkSectionParity(
                document,
                locator.segPaths,
                locator.segTextLen,
              );
              parityCache.set(section.href, parity);
              parityJustComputed = true;
            }
            if (!parity.ok) {
              return fail(
                "section-parity-failed",
                { sectionHref: section.href, parity },
                { warn: parityJustComputed },
              );
            }

            const rangeResult = diagnoseRangeFromDomPath(
              document,
              locator.segPaths,
              locator.loc,
            );
            // Parity guard (plan D7/P2): the browser-parsed section DOM must
            // match the server's extraction-time jsdom parse structurally. A
            // mismatch means the captured path no longer lands on the same
            // text — skip the highlight rather than risk a wrong one.
            if (!rangeResult.ok) {
              return fail("range-path-failed", {
                sectionHref: section.href,
                failure: rangeResult.failure,
              });
            }
            const { range } = rangeResult;

            const resolvedText = normalizeText(range.toString()).text;
            const expectedText = normalizeText(locator.expectedRaw).text;
            if (resolvedText !== expectedText) {
              return fail("text-mismatch", {
                sectionHref: section.href,
                expectedText,
                resolvedText,
              });
            }

            let cfi: string;
            try {
              // Pure and detached-safe: section.cfiFromRange is
              // `new EpubCFI(range, this.cfiBase).toString()` (section.js) —
              // it reads only the constant cfiBase and walks the range's
              // OWN document, so a range from our detached document is
              // fine; the locate sweep generates CFIs the same way.
              cfi = section.cfiFromRange(range);
            } catch (error) {
              return fail("cfi-generation-failed", {
                sectionHref: section.href,
                error,
              });
            }
            if (!alive()) return fail("reader-not-ready");
            resumeTarget.cfi = cfi;
            // Visible fast path: word-to-word linking usually stays on the
            // page already displayed — skip display entirely and just move
            // the highlight, avoiding repagination churn. Otherwise route
            // the display through the latest-wins scheduler (never two
            // displays in flight — overlapping calls wedge epub.js).
            if (!isCfiDisplayed(cfi)) {
              const outcome = await displayScheduler(cfi);
              if (overtaken()) return { ok: true, superseded: true };
              if (outcome === "superseded") {
                // A newer locate replaced this one before it displayed: the
                // newer locate owns the screen AND the highlight. Not a
                // failure — this token was simply overtaken by the link.
                return { ok: true, cfi };
              }
            }

            if (!alive()) return fail("reader-not-ready");
            // The swap happens at one point, after any page display: the old
            // word highlight comes off just as the new one goes on. The
            // performance meter (a no-op unless on) times the whole swap.
            markHighlight();
            // Re-locating the same word leaves no copy over the active one.
            if (activeHighlight.cfi !== cfi) leaveWordTrail();
            removeHighlight();
            try {
              rendition.annotations.highlight(
                cfi,
                {},
                undefined,
                "bp-align-hl",
              );
              activeHighlight.cfi = cfi;
            } catch {
              /* highlight is best-effort; navigation already happened */
            }
            return { ok: true, cfi };
          },
          search: async (query) => {
            const trimmed = query.trim();
            if (!book || trimmed.length === 0) return;
            pushSearch({
              query: trimmed,
              searching: true,
              results: [],
              activeIndex: null,
            });
            const results = await searchSpine(book, trimmed);
            if (!alive()) return;
            pushSearch({
              query: trimmed,
              searching: false,
              results,
              activeIndex: null,
            });
          },
          setTheme: (name) => {
            if (!rendition) return;
            // The text reflows, so word trail copies would sit at stale
            // positions; the same for a font change.
            clearWordTrail();
            rendition.themes.select(name);
            // Re-apply (or clear) the standing font override for the NEW
            // theme — a font choice made under `light` must not silently
            // persist once the user cycles to `default` (see `applyFont`).
            applyFont(name, fontRef.current);
            setThemeState(name);
            // Keep the <html> attribute in step: it, not React state, drives
            // the wrapper background (see the return statement below and the
            // pre-hydration script in routes/__root.tsx). `default` and
            // `light` share the light surface, so only `dark` sets it.
            if (name === "dark") {
              document.documentElement.setAttribute(READER_THEME_ATTR, name);
            } else {
              document.documentElement.removeAttribute(READER_THEME_ATTR);
            }
            try {
              localStorage.setItem(themeKey(), name);
            } catch {
              /* storage full/blocked — preference just won't persist */
            }
            callbacksRef.current.onThemeChange?.(name);
            redisplayCurrentPosition();
          },
          setFont: (name) => {
            if (!rendition) return;
            clearWordTrail();
            // Gated the same way as the theme-change path above: under
            // `default` this clears the override rather than injecting the
            // new font, so book-default stays honest even while the
            // preference itself is recorded for when the user next picks
            // `light`/`dark`.
            applyFont(themeRef.current, name);
            setFontState(name);
            try {
              localStorage.setItem(fontKey(), name);
            } catch {
              /* storage full/blocked — preference just won't persist */
            }
            callbacksRef.current.onFontChange?.(name);
            redisplayCurrentPosition();
          },
          setTrailPersistence: (ms) => {
            setTrailPersistenceMs(ms);
            try {
              localStorage.setItem(TRAIL_PERSISTENCE_KEY, String(ms));
            } catch {
              /* storage full/blocked — preference just won't persist */
            }
            callbacksRef.current.onTrailPersistenceChange?.(ms);
          },
        });

        // Initial position, NON-BLOCKING, through the same latest-wins
        // scheduler as locate/resize displays (display() accepts hrefs as
        // well as CFIs), so an init display can never overlap an early
        // link locate — and a wedged one costs its timeout, not a
        // deadlock. First open: saved location, else the first readable
        // (non-cover) spine item so text, not cover art, is the default
        // surface.
        // The ebook chapters: their anchor checks read every file a chapter
        // targets, so they start only once the first display has settled
        // (or timed out), never delaying opening or the resume.
        const openedBook = book;
        const loadChapters = () => {
          if (!alive()) return;
          loadEbookChapters(openedBook).then(
            (loaded) => {
              if (!alive()) return;
              chapterSet = loaded;
              publishChapters({
                ...NO_CHAPTER_SNAPSHOT,
                chapters: loaded.chapters,
                ...chapterPlace(),
              });
            },
            (error: unknown) => {
              console.warn("[reader] ebook chapters failed to load", error);
            },
          );
        };
        const savedCfi = localStorage.getItem(cfiKey(bookIdRef.current));
        const initialTarget = savedCfi ?? firstReadableHref(book);
        if (initialTarget) {
          void displayScheduler(initialTarget)
            .finally(loadChapters)
            .then((outcome) => {
              // "superseded": an early link locate already took the
              // screen — it owns the position; no cover-advance either.
              if (outcome === "superseded") return;
              // Cover pages hide behind generic hrefs too: if the first
              // view has almost no text (image-only page), advance once so
              // first open shows readable content. Direct call is fine —
              // single and rare, and only when nothing superseded us.
              // visibleTextLength is null when NO view rendered at all —
              // e.g. this "done" was a timeout self-heal, where next()
              // would throw synchronously on the unstarted manager — so
              // only a genuinely rendered near-empty page advances.
              if (!savedCfi && alive() && rendition) {
                const textLength = visibleTextLength(rendition);
                if (textLength !== null && textLength < 200) {
                  void rendition.next();
                }
              }
            })
            .catch((error: unknown) => {
              console.warn("[reader] initial display failed", error);
            });
        } else {
          // No saved position and no readable spine href to aim at: let
          // epub.js pick its default start (still non-blocking).
          void rendition.display().finally(loadChapters);
        }
      } catch (error) {
        if (alive()) {
          callbacksRef.current.onError(
            error instanceof Error ? error.message : "Failed to load EPUB",
          );
        }
      }
    };

    void init();

    return () => {
      destroyed = true;
      container.removeEventListener("wheel", handleWheel);
      for (const document of [...frameListeners.keys()]) {
        disposeFrame(document);
      }
      setWordTrailCopyCount(() => 0);
      pillObserver.disconnect();
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      callbacksRef.current.onController(null);
      callbacksRef.current.onChapterSnapshot(NO_CHAPTER_SNAPSHOT);
      callbacksRef.current.onPageTurns?.(NO_PAGE_TURNS);
      callbacksRef.current.onSearchState(EMPTY_SEARCH);
      try {
        book?.destroy();
      } catch {
        /* already torn down */
      }
    };
    // Lifecycle keyed to the asset identity only (experiment lesson).
  }, [epubUrl]);

  // Outer clipping only. The wrapper still needs its own background (epub.js
  // themes reach the content iframe, never this element, so a dark page would
  // otherwise float in a permanently white frame) — but that background is NOT
  // rendered from React state. It comes from CSS keyed on the
  // `data-reader-theme` attribute the pre-hydration script in `__root.tsx`
  // stamps on <html>.
  //
  // Why: the theme is read from localStorage, which the SERVER cannot see, so
  // a state-driven className renders `bg-white` on the server and `bg-slate-900`
  // on the client. React makes no guarantee that attribute mismatches are
  // patched up (react.dev/reference/react-dom/client/hydrateRoot), so the
  // server's white survived hydration — the exact white-frame flash the stored
  // preference was meant to prevent. Setting the attribute before first paint
  // takes the decision out of the hydration path entirely.
  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="reader-surface h-full w-full overflow-hidden"
        data-testid="epub-reader"
      />
    </div>
  );
}

// epubjs's Spine type hides its sections; the runtime shape is stable.
// NB: spine.items are manifest entries — only spine.spineItems are Section
// objects with load/find/unload.
interface SpineItemLike {
  href: string;
  /** Resolved asset URL (section.js sets it from the spine item) — what
   * book.load() takes for a detached content fetch. */
  url: string;
  linear: boolean;
  load: (loader: unknown) => Promise<unknown>;
  unload: () => void;
  find: (query: string) => Array<{ cfi: string; excerpt: string }>;
  /** Populated between load() and unload(). */
  document?: Document;
  cfiFromRange: (range: Range) => string;
}

function spineItems(book: Book): Array<SpineItemLike> {
  return (book.spine as unknown as { spineItems: Array<SpineItemLike> })
    .spineItems;
}

/**
 * Coerce a book.load() response into a Document, for locate's detached
 * section loads. For archived (zip) books — this app always opens
 * `openAs: "epub"` — epub.js 0.3.93 parses content by FILE EXTENSION before
 * returning (archive.js handleResponse: "xhtml" -> application/xhtml+xml,
 * "html"/"htm" -> text/html, xml/opf/ncx -> text/xml; the HTTP request
 * path in utils/request.js applies the same rule), so a content document
 * normally arrives already parsed. Only an unrecognized extension falls
 * through as a raw string — parsed here with the same extension rule
 * (defaulting to XHTML, the EPUB content-document type). Null when the
 * response is neither.
 */
function documentFromSectionResponse(
  response: unknown,
  href: string,
): Document | null {
  if (
    typeof response === "object" &&
    response !== null &&
    (response as Node).nodeType === 9 /* Node.DOCUMENT_NODE */
  ) {
    return response as Document;
  }
  if (typeof response === "string") {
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
  return null;
}

function firstReadableHref(book: Book): string | null {
  for (const item of spineItems(book)) {
    if (item.linear && !/cover/i.test(item.href)) return item.href;
  }
  return null;
}

/** Text length across the rendered views; null when nothing is rendered (or
 * the manager isn't inspectable) — callers must not treat that as "empty
 * page": an unrendered rendition (e.g. a display that wedged and was
 * self-healed by the scheduler) has no page to advance past, and epub.js
 * next() throws synchronously on its unstarted manager. */
function visibleTextLength(rendition: Rendition): number | null {
  try {
    const contents = (
      rendition as unknown as {
        getContents: () => Array<{ document?: Document }>;
      }
    ).getContents();
    if (contents.length === 0) return null;
    return contents.reduce((sum, c) => {
      const text = c.document?.body.textContent ?? "";
      return sum + text.trim().length;
    }, 0);
  } catch {
    return null; // unknown: don't skip anything
  }
}

/** Spine-wide search: load/find/unload per section, capped and deduped.
 * NB: item.load/unload MUTATE shared Section state — the same contention
 * class that wedged rendition.display when locate did it (locate now loads
 * detached via book.load). Tolerated here because search is user-paced and
 * rare; if search ever runs concurrently with displays, give it the same
 * detached treatment. */
async function searchSpine(
  book: Book,
  query: string,
): Promise<Array<SearchResult>> {
  const results: Array<SearchResult> = [];
  const seen = new Set<string>();
  for (const item of spineItems(book)) {
    if (results.length >= MAX_RESULTS) break;
    try {
      await item.load(book.load.bind(book));
      for (const found of item.find(query)) {
        if (results.length >= MAX_RESULTS) break;
        if (typeof found.cfi !== "string" || seen.has(found.cfi)) continue;
        seen.add(found.cfi);
        results.push({ cfi: found.cfi, excerpt: found.excerpt || query });
      }
    } catch {
      /* malformed section: skip, keep searching */
    } finally {
      try {
        item.unload();
      } catch {
        /* ignore unload noise */
      }
    }
  }
  return results;
}
