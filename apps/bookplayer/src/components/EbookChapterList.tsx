/**
 * The ebook chapter list: every ebook chapter, nested as in the book, opened
 * with the one on screen marked and centered. Without `onPick` it is only to
 * look at: it scrolls, and nothing in it can be pressed.
 */

import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

import { PopupPanel } from "#/components/PopupPanel";
import type { EbookChapter, EbookChapterId } from "#/lib/ebook-chapters";

/** One width for the panel's size and place: a phone's window, less a margin. */
const WIDTH = "min(28rem, 100vw - 1.5rem)";

interface EbookChapterListProps {
  /** In TOC preorder. */
  chapters: ReadonlyArray<EbookChapter>;
  /** null: none is marked, and the list opens at its top. */
  onScreenId: EbookChapterId | null;
  /** What it opens under, in px of the window: its top edge and its middle. */
  under: { top: number; center: number };
  openerRef: RefObject<HTMLElement | null>;
  onPick?: (id: EbookChapterId) => void;
  onClosed: () => void;
}

export function EbookChapterList({
  chapters,
  onScreenId,
  under,
  openerRef,
  onPick,
  onClosed,
}: EbookChapterListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  // On opening only: the mark may move while the list is read. The panel, a
  // child, has already opened: its layout effect runs first.
  useLayoutEffect(() => {
    const onScreen =
      listRef.current?.querySelector<HTMLElement>("[aria-current] > *");
    onScreen?.scrollIntoView({ block: "center" });
    onScreen?.focus({ preventScroll: true });
  }, []);

  return (
    <PopupPanel
      label="Ebook chapters"
      place={{
        top: under.top,
        // Centered, but never past the window's edges.
        left: `clamp(0.75rem, ${under.center}px - ${WIDTH} / 2, 100vw - ${WIDTH} - 0.75rem)`,
        width: WIDTH,
      }}
      openerRef={openerRef}
      onClosed={onClosed}
      onKey={(event) => moveFocus(event, listRef.current)}
      className="max-h-[60dvh] py-1.5"
    >
      {/* A pick submits the form, which closes the panel. */}
      <form method="dialog">
        <ul ref={listRef}>
          {chapters.map((chapter) => {
            const onScreen = chapter.id === onScreenId;
            // On the row, so that a wrapped name stays under its start.
            const nesting = { paddingLeft: `${1 + chapter.depth * 1.25}rem` };
            const look = [
              "block w-full py-2 pr-4 text-left wrap-anywhere",
              chapter.broken && "text-faint",
              onScreen && "bg-primary-tint text-primary",
            ]
              .filter(Boolean)
              .join(" ");
            const name = chapter.broken ? `✗ ${chapter.label}` : chapter.label;
            return (
              <li key={chapter.id} aria-current={onScreen || undefined}>
                {onPick ? (
                  <button
                    type="submit"
                    disabled={chapter.broken}
                    // Picking the chapter on screen only closes the list.
                    onClick={() => !onScreen && onPick(chapter.id)}
                    style={nesting}
                    className={`${look} outline-none transition-colors enabled:hover:bg-raised focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset`}
                  >
                    {name}
                  </button>
                ) : (
                  <div style={nesting} className={look}>
                    {name}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </form>
    </PopupPanel>
  );
}

/** Up, Down, Home and End move between the ebook chapters that can be picked. With
 *  none, the browser scrolls the list instead. */
function moveFocus(event: KeyboardEvent, list: HTMLElement | null): void {
  if (event.altKey || event.ctrlKey || event.metaKey || !list) return;
  const rows = [
    ...list.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  ];
  const at = rows.findIndex((row) => row === document.activeElement);
  const to = {
    ArrowDown: at + 1,
    ArrowUp: at - 1,
    Home: 0,
    End: rows.length - 1,
  }[event.key];
  if (to === undefined || rows.length === 0) return;
  event.preventDefault();
  rows[Math.min(Math.max(to, 0), rows.length - 1)]?.focus();
}
