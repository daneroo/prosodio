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
 */

/** Local mode plays audio itself and can seek; follow mode cannot. */
export type PlayerMode = "local-mode" | "follow-mode";

export type TranscriptView = "alignment" | "cues";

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
  const local = mode === "local-mode";
  switch (gesture) {
    case "row-click":
    case "word-click":
      if (local) {
        const seek: Effect = { kind: "seek" };
        return view === "alignment" && wordMatched && gesture === "word-click"
          ? [seek, { kind: "show-in-ebook" }]
          : [seek];
      }
      return view === "alignment" && wordMatched
        ? [{ kind: "show-in-ebook" }, { kind: "unlink" }]
        : NOTHING;
    case "ebook-double-click":
      return local
        ? [{ kind: "seek" }]
        : [{ kind: "notice", message: FOLLOW_MODE_SEEK_NOTICE }];
    case "ebook-navigate":
      return [{ kind: "unlink" }];
    case "relink":
      return [{ kind: "link" }, { kind: "show-in-ebook" }];
  }
}
