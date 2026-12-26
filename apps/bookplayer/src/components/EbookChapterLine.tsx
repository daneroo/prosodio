/**
 * The line above the ebook's text: « ‹ the ebook chapter on screen › », then
 * search at the right. Tapping the ebook chapter opens the whole list. Free of
 * alignment and sync knowledge: its page turns, chapter steps and picks go
 * up to the player view, which passes them through the ebook navigation gate.
 */
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";

import { EbookChapterList } from "#/components/EbookChapterList";
import { ScrollingTitle } from "#/components/ScrollingTitle";
import type { PopupCorner } from "#/components/PopupPanel";
import type {
  EbookChapterId,
  EbookChapterSnapshot,
} from "#/lib/ebook-chapters";

const CONTROL =
  "shrink-0 p-1 text-quiet transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint";

interface EbookChapterLineProps {
  /** The ebook chapters, the one on screen, and whether `«` and `»` have
   * somewhere to go. */
  snapshot: EbookChapterSnapshot;
  /** Whether `‹` and `›` have a page to go to. */
  canTurn: { back: boolean; forward: boolean };
  /** Whether ebook navigation is allowed (false in follow mode): otherwise
   * every control shows disabled, except the ebook chapter, whose list opens
   * to look at. */
  navigable: boolean;
  searchOpen: boolean;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  /** Ebook navigation, through the player view's gate. */
  onPageTurn: (direction: -1 | 1) => void;
  onChapterPick: (id: EbookChapterId) => void;
  onChapterStep: (direction: -1 | 1) => void;
}

export function EbookChapterLine({
  snapshot,
  canTurn,
  navigable,
  searchOpen,
  onOpenSearch,
  onCloseSearch,
  onPageTurn,
  onChapterPick,
  onChapterStep,
}: EbookChapterLineProps) {
  const { chapters, onScreenId, canStep } = snapshot;
  const chapterRef = useRef<HTMLButtonElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  /** The list's corner, under the line; null while closed. */
  const [corner, setCorner] = useState<PopupCorner | null>(null);
  const openList = () => {
    const line = lineRef.current?.getBoundingClientRect();
    if (line) setCorner({ top: line.bottom, left: line.left });
  };

  return (
    <div className="shrink-0 px-3 py-1">
      <div ref={lineRef} className="flex items-center gap-1">
        <Step
          icon={ChevronsLeft}
          label="Previous chapter"
          disabled={!navigable || !canStep.back}
          onStep={() => onChapterStep(-1)}
        />
        <Step
          icon={ChevronLeft}
          label="Previous page"
          disabled={!navigable || !canTurn.back}
          onStep={() => onPageTurn(-1)}
        />
        {chapters.length > 0 && (
          <button
            ref={chapterRef}
            type="button"
            onClick={openList}
            className="flex min-w-0 items-center gap-1 px-1 py-1 text-sm text-quiet transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus"
            aria-haspopup="dialog"
            aria-expanded={corner !== null}
          >
            <ScrollingTitle
              text={
                chapters.find((chapter) => chapter.id === onScreenId)?.label ??
                "Chapters…"
              }
            />
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        <Step
          icon={ChevronRight}
          label="Next page"
          disabled={!navigable || !canTurn.forward}
          onStep={() => onPageTurn(1)}
        />
        <Step
          icon={ChevronsRight}
          label="Next chapter"
          disabled={!navigable || !canStep.forward}
          onStep={() => onChapterStep(1)}
        />
        <button
          type="button"
          onClick={searchOpen ? onCloseSearch : onOpenSearch}
          disabled={!navigable}
          className={`${CONTROL} ml-auto`}
          aria-label={searchOpen ? "Close search" : "Search book"}
        >
          {searchOpen ? (
            <X className="h-4 w-4" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </button>
      </div>
      {corner && (
        <EbookChapterList
          chapters={chapters}
          onScreenId={onScreenId}
          corner={corner}
          onPick={navigable ? onChapterPick : undefined}
          openerRef={chapterRef}
          onClosed={() => setCorner(null)}
        />
      )}
    </div>
  );
}

function Step({
  icon: Icon,
  label,
  disabled,
  onStep,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onStep: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onStep}
      disabled={disabled}
      className={CONTROL}
      aria-label={label}
    >
      <Icon className="h-5 w-5" strokeWidth={2.75} />
    </button>
  );
}
