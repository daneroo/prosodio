/**
 * The detail line under the views box, and the two things that take it over:
 * a confirmation (⏎ yes, Esc no) and a short message that fades.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { After } from "./deps.ts";
import { C, type Seg, s } from "./draw.tsx";

/** How long a message stays on the detail line. */
export const MESSAGE_FADE_MS = 2500;

/** A question on the detail line: ⏎ runs `yes`, Esc drops it. */
export interface Confirmation {
  text: string;
  yes: () => void;
}

/** The detail line, by priority: the confirmation, then the message, then
 * what the view shows for the selected row. */
export function detailSegs({
  confirmation,
  message,
  selected,
}: {
  confirmation: Confirmation | null;
  message: string;
  selected: Seg[];
}): Seg[] {
  if (confirmation)
    return [s(" ? ", C.yellow, true), s(confirmation.text, C.yellow, true)];
  if (message) return [s(" · ", C.yellow), s(message, C.yellow)];
  return selected;
}

/** The current message and `flash`, which shows one for MESSAGE_FADE_MS
 * (a newer message replaces it and restarts the wait). */
export function useMessage(after: After): [string, (message: string) => void] {
  const [message, setMessage] = useState("");
  const cancel = useRef<() => void>(() => {});
  useEffect(() => () => cancel.current(), []);
  const flash = useCallback(
    (m: string) => {
      cancel.current();
      setMessage(m);
      cancel.current = after(MESSAGE_FADE_MS, () => setMessage(""));
    },
    [after],
  );
  return [message, flash];
}

/** The open confirmation, `ask` to open one, and `answer`, which a key goes
 * to first: while a confirmation is open it takes every key (⏎ yes, Esc no,
 * the rest ignored) and returns true. */
export function useConfirmation() {
  // The ref answers keys that arrive before the next render exactly once.
  const open = useRef<Confirmation | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const ask = useCallback((c: Confirmation | null) => {
    open.current = c;
    setConfirmation(c);
  }, []);
  const answer = useCallback(
    (key: { name: string }) => {
      const c = open.current;
      if (!c) return false;
      if (key.name === "return" || key.name === "escape") ask(null);
      if (key.name === "return") c.yes();
      return true;
    },
    [ask],
  );
  return { confirmation, ask, answer };
}
