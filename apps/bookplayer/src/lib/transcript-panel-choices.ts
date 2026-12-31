/**
 * The transcript panel's choices: whether it is open, which view it shows and
 * whether the alignment view shows steps. Global, not per book, and kept in
 * localStorage. A visit (player-visit.ts) has its own, forgotten with it.
 */

import { useCallback, useEffect, useState } from "react";

import type { TranscriptView } from "#/lib/player-rules";

/** The key keeps its original name so stored preferences survive. */
const OPEN_KEY = "bookplayer:align-open";
const VIEW_KEY = "bookplayer:transcript-view";
const STEPS_KEY = "bookplayer:transcript-steps";

export interface StepsSetting {
  shown: boolean;
  onToggle: () => void;
}

export interface TranscriptPanelChoices {
  open: boolean;
  toggleOpen: () => void;
  /** The listener's choice. The view shown comes from the player rules; a
   *  fallback to the cues view never changes this. */
  view: TranscriptView;
  chooseView: (view: TranscriptView) => void;
  /** null in follow mode, which has no steps. */
  steps: StepsSetting | null;
}

export function useTranscriptPanelChoices({
  openAtFirst,
  visiting,
  localMode,
}: {
  /** Whether the panel is open until the listener chooses. */
  openAtFirst: boolean;
  visiting: boolean;
  localMode: boolean;
}): TranscriptPanelChoices {
  const persist = !visiting;
  const [open, setOpen] = useChoice(OPEN_KEY, openAtFirst, ON_OFF, persist);
  const [view, chooseView] = useChoice<TranscriptView>(
    VIEW_KEY,
    "alignment",
    VIEWS,
    persist,
  );
  const [shown, setShown] = useChoice(STEPS_KEY, visiting, ON_OFF, persist);
  return {
    open,
    toggleOpen: () => setOpen(!open),
    view,
    chooseView,
    steps: localMode ? { shown, onToggle: () => setShown(!shown) } : null,
  };
}

/** Each possible value with the string it is stored as. */
type Values<T> = ReadonlyArray<readonly [T, string]>;

const ON_OFF: Values<boolean> = [
  [true, "1"],
  [false, "0"],
];
const VIEWS: Values<TranscriptView> = [
  ["alignment", "alignment"],
  ["cues", "cues"],
];

/** One choice and its setter. `persist` false: starts at `initial` and is
 *  forgotten with the page. */
function useChoice<T>(
  key: string,
  initial: T,
  values: Values<T>,
  persist: boolean,
): [T, (next: T) => void] {
  const [value, setValue] = useState(initial);
  // Read after mount, not in the initializer: the server can't see
  // localStorage, so reading it during render would mismatch hydration.
  useEffect(() => {
    if (!persist) return;
    try {
      const raw = localStorage.getItem(key);
      const known = values.find(([, text]) => text === raw);
      if (known) setValue(known[0]);
    } catch {
      /* persistence is best-effort */
    }
  }, [key, values, persist]);
  const choose = useCallback(
    (next: T) => {
      setValue(next);
      if (!persist) return;
      try {
        const text = values.find(([known]) => known === next)?.[1];
        if (text !== undefined) localStorage.setItem(key, text);
      } catch {
        /* persistence is best-effort */
      }
    },
    [key, values, persist],
  );
  return [value, choose];
}
