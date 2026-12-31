/**
 * A title on one line. One that doesn't fit ends in "…", scrolls through once
 * when its text changes, then rests. One that fits never moves, and none does
 * when the system asks for reduced motion.
 */

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

/** Readable from the couch. */
const PX_PER_SEC = 45;
/** Rest before it moves: time to read the start. */
const DELAY_MS = 1500;
/** Rest with the end in view. */
const HOLD_MS = 1500;
const RETURN_MS = 500;

interface ScrollingTitleProps {
  /** A new text scrolls; anything else that changes doesn't. */
  text: string;
  /** What follows the text on the same line, such as the author. */
  after?: ReactNode;
}

export function ScrollingTitle({ text, after }: ScrollingTitleProps) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const box = boxRef.current;
    const line = lineRef.current;
    if (!box || !line) return;
    let animation: Animation | undefined;
    // Set only while it scrolls: it drops the "…" and makes the line an
    // inline block, which can be moved but which some browsers would cut
    // without a "…" at rest.
    const rest = () => {
      delete box.dataset.scrolling;
    };
    const timer = setTimeout(() => {
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const distance = box.scrollWidth - box.clientWidth;
      if (distance <= 0) return;
      box.dataset.scrolling = "";
      animation = scrollThrough(line, distance);
      animation.onfinish = rest;
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      animation?.cancel();
      rest();
    };
  }, [text]);

  return (
    <span
      ref={boxRef}
      className="group block min-w-0 truncate data-scrolling:text-clip"
    >
      <span ref={lineRef} className="group-data-scrolling:inline-block">
        {text}
        {after}
      </span>
    </span>
  );
}

/** To the end, a rest there, and back. */
function scrollThrough(line: HTMLElement, distance: number): Animation {
  const outMs = (distance / PX_PER_SEC) * 1000;
  const duration = outMs + HOLD_MS + RETURN_MS;
  const start = "none";
  const end = `translateX(${-distance}px)`;
  return line.animate(
    [
      { transform: start, offset: 0 },
      { transform: end, offset: outMs / duration },
      { transform: end, offset: (outMs + HOLD_MS) / duration },
      { transform: start, offset: 1 },
    ],
    { duration },
  );
}
