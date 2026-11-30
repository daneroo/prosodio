/**
 * Player rules: what each gesture does, per player mode and transcript view.
 * One table, resolved here, carried out by PlayerView. Pure: no React, no
 * DOM, no epub.js, no imports at all.
 *
 * | Gesture                   | Local mode               | Follow mode                |
 * | ------------------------- | ------------------------ | -------------------------- |
 * | Row, alignment view       | seek                     | show first matched, unlink |
 * | Word, alignment view      | seek + show, link stays  | show, unlink               |
 * | Row/word, cues view       | seek                     | nothing                    |
 * | Double-click in the ebook | seek, link stays         | notice                     |
 * | Chapters/pager/search     | unlink                   | unlink                     |
 * | Link toggle on            | link + show current word | same                       |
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
  | "row-click"
  | "word-click"
  | "ebook-double-click"
  | "ebook-navigate"
  | "relink";

export type Effect =
  | { kind: "seek" }
  | { kind: "show-in-ebook" }
  | { kind: "link" }
  | { kind: "unlink" }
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
    case "ebook-navigate":
      return [{ kind: "unlink" }];
    case "relink":
      return [{ kind: "link" }, { kind: "show-in-ebook" }];
  }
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
