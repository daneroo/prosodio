/**
 * Player rules: what each gesture does, per player mode and transcript view.
 * One table, resolved here, carried out by PlayerView. Pure: no React, no
 * DOM, no epub.js, no imports at all.
 *
 * | Gesture                   | Local mode                  | Follow mode                |
 * | ------------------------- | --------------------------- | -------------------------- |
 * | Row, alignment view       | seek                        | show first matched, unlink |
 * | Word, alignment view      | seek + show, link stays     | show, unlink               |
 * | Row/word, cues view       | seek                        | nothing                    |
 * | Double-click in the ebook | seek, link stays            | notice                     |
 * | Ebook navigation          | unlink + navigate           | same                       |
 * | Search mini-pager step    | navigate, link stays        | same                       |
 * | Ebook navigation, nowhere | nothing (dead link: notice) | same                       |
 * | Link toggle on            | link + show current word    | same                       |
 *
 * Ebook navigation (page turn by button or key, ebook chapter pick, chapter
 * step by button or key, search result jump, link in the book's text) passes
 * one gate,
 * `resolveEbookNavigation`: it never seeks, and an action that is disabled or
 * leads nowhere is rejected before anything unlinks or moves.
 *
 * Arrow keys go to whichever side has the keys (`resolveArrowKey`): the ebook
 * panel turns the page or, with Shift, steps chapters; the audio skips.
 *
 * The link while the page is hidden (another tab, another workspace, a locked
 * screen), the same in both modes: an active word change locates only while
 * linked and the page is visible, and the page becoming visible while linked
 * locates the active word once.
 */

/** Local mode plays audio itself and can seek; follow mode cannot. */
export type PlayerMode = "local-mode" | "follow-mode";

export type TranscriptView = "alignment" | "cues";

/** The alignment's load state, as the player view's sync core reports it. */
export type AlignmentStatus = "loading" | "ready" | "error" | "unavailable";

export interface ViewSelectionInput {
  /** The listener's global view choice; "alignment" until they choose. */
  stored: TranscriptView;
  hasEpub: boolean;
  alignment: AlignmentStatus;
}

export interface ViewSelection {
  /** The view the transcript panel shows. */
  view: TranscriptView;
  /** Whether the view toggle shows: only when both views are possible. */
  toggle: boolean;
}

/**
 * Which view the transcript panel shows. The alignment view needs an EPUB and
 * a ready alignment; without them the cues view stands in. The fallback never
 * rewrites the stored choice, so the next aligned book opens in the view the
 * listener chose.
 */
export function selectView({
  stored,
  hasEpub,
  alignment,
}: ViewSelectionInput): ViewSelection {
  const alignmentPossible = hasEpub && alignment === "ready";
  return {
    view: alignmentPossible ? stored : "cues",
    toggle: alignmentPossible,
  };
}

export type Gesture =
  "row-click" | "word-click" | "ebook-double-click" | "relink";

export type Effect =
  | { kind: "seek" }
  | { kind: "show-in-ebook" }
  | { kind: "link" }
  | { kind: "unlink" }
  /** Carry out the ebook navigation itself: turn the page, display the
   *  chapter, the search result or the link's destination. */
  | { kind: "navigate-ebook" }
  | { kind: "notice"; message: string }
  | { kind: "nothing" };

export interface GestureInput {
  gesture: Gesture;
  mode: PlayerMode;
  view: TranscriptView;
  /** Row click: the cue has a matched word. Word click: the word is matched.
   *  Ignored by the other gestures. */
  wordMatched: boolean;
}

export const FOLLOW_MODE_SEEK_NOTICE = "can't move the audio while following";

const NOTHING: Array<Effect> = [{ kind: "nothing" }];

/** Player mode derives from whether the player can seek. */
export function playerModeFor(canSeek: boolean): PlayerMode {
  return canSeek ? "local-mode" : "follow-mode";
}

export function resolveGesture({
  gesture,
  mode,
  view,
  wordMatched,
}: GestureInput): Array<Effect> {
  const inLocalMode = mode === "local-mode";
  switch (gesture) {
    case "row-click":
    case "word-click":
      if (inLocalMode) {
        const seek: Effect = { kind: "seek" };
        return view === "alignment" && wordMatched && gesture === "word-click"
          ? [seek, { kind: "show-in-ebook" }]
          : [seek];
      }
      return view === "alignment" && wordMatched
        ? [{ kind: "show-in-ebook" }, { kind: "unlink" }]
        : NOTHING;
    case "ebook-double-click":
      return inLocalMode
        ? [{ kind: "seek" }]
        : [{ kind: "notice", message: FOLLOW_MODE_SEEK_NOTICE }];
    case "relink":
      return [{ kind: "link" }, { kind: "show-in-ebook" }];
  }
}

/** The ebook navigations, each a move of the ebook position by the user. */
export type EbookNavigation =
  | "page-turn"
  | "chapter-pick"
  /** `«` `»`: the previous or next ebook chapter off the displayed page. */
  | "chapter-step"
  | "search-result"
  /** Prev/next in the search mini-pager: paging the match already chosen. */
  | "search-step"
  /** A link in the book's text. */
  | "text-link";

export interface EbookNavigationInput {
  navigation: EbookNavigation;
  mode: PlayerMode;
  /** Whether the action is enabled and leads somewhere: false for a control
   *  that isn't ready, a missing result, or a link whose file doesn't exist. */
  hasDestination: boolean;
}

export const DEAD_LINK_NOTICE = "this link leads nowhere in the book";

/**
 * The one gate every ebook navigation passes. It unlinks and never seeks;
 * the search mini-pager alone keeps the link, since it pages the match
 * already chosen. Without a destination nothing unlinks or moves, and a dead
 * link in the text says so. Player mode is an input so follow mode can lock
 * ebook navigation; today both modes behave alike.
 */
export function resolveEbookNavigation({
  navigation,
  hasDestination,
}: EbookNavigationInput): Array<Effect> {
  if (!hasDestination) {
    return navigation === "text-link"
      ? [{ kind: "notice", message: DEAD_LINK_NOTICE }]
      : NOTHING;
  }
  return navigation === "search-step"
    ? [{ kind: "navigate-ebook" }]
    : [{ kind: "unlink" }, { kind: "navigate-ebook" }];
}

/** Audio skips on the arrow keys, in seconds: plain and with Shift. */
export const ARROW_SKIP_SEC = 15;
export const SHIFT_ARROW_SKIP_SEC = 60;

export interface ArrowKeyInput {
  key: string;
  shift: boolean;
  /** Alt, Ctrl or Meta held: left to the browser. */
  otherModifier: boolean;
  /** Focus is in a field that uses arrow keys itself (an input such as the
   *  search box or the seek slider, a select such as the ebook chapter
   *  selector, a textarea, an editable). */
  inField: boolean;
  /** The ebook panel has the keys: the key comes from inside the EPUB's
   *  frame, or the listener last clicked or focused inside the ebook panel.
   *  Otherwise the audio has them, as when nothing has been focused yet. */
  ebookHasKeys: boolean;
}

export type ArrowKeyAction =
  | { kind: "page-turn"; direction: -1 | 1 }
  | { kind: "chapter-step"; direction: -1 | 1 }
  | { kind: "audio-skip"; seconds: number }
  | { kind: "nothing" };

/**
 * Who the arrow keys act on. The ebook panel: `←` `→` turn the page,
 * `Shift+←` `Shift+→` step chapters as `«` `»` (ebook navigations, through
 * the gate). The audio: `←` `→` skip 15 s, `Shift+←` `Shift+→` skip 60 s.
 */
export function resolveArrowKey({
  key,
  shift,
  otherModifier,
  inField,
  ebookHasKeys,
}: ArrowKeyInput): ArrowKeyAction {
  const direction = key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0;
  if (direction === 0 || otherModifier || inField) return { kind: "nothing" };
  if (ebookHasKeys) {
    return { kind: shift ? "chapter-step" : "page-turn", direction };
  }
  return {
    kind: "audio-skip",
    seconds: direction * (shift ? SHIFT_ARROW_SKIP_SEC : ARROW_SKIP_SEC),
  };
}

export interface LinkLocateInput {
  linked: boolean;
  /** Whether the page is visible now. */
  pageVisible: boolean;
  /** Whether the reader and the alignment are ready to locate. */
  ready: boolean;
  /** The active word's ebook word; null when it has none (unmatched). */
  activeSeq: number | null;
  /** The ebook word last located; forgotten (-1) whenever the page hides, so
   *  that the return locates the active word even if it hasn't changed. */
  lastLocatedSeq: number;
}

/**
 * Whether the link locates the active word now. A hidden page's rendering is
 * paused, so locates made then only queue page moves that play out as a
 * flutter on return. While hidden the link holds still; once the page is
 * visible again (and the reader ready), one locate takes the ebook panel to
 * the active word. The same in both player modes.
 */
export function resolveLinkLocate({
  linked,
  pageVisible,
  ready,
  activeSeq,
  lastLocatedSeq,
}: LinkLocateInput): Array<Effect> {
  const locate =
    linked &&
    pageVisible &&
    ready &&
    activeSeq !== null &&
    activeSeq !== lastLocatedSeq;
  return locate ? [{ kind: "show-in-ebook" }] : NOTHING;
}
