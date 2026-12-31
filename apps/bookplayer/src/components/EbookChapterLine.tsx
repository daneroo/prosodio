/**
 * The line above the ebook's text: « ‹ at the left edge, › » and search at the
 * right, the ebook chapter on screen centered between. Tapping the ebook chapter opens the whole list. Free of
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
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";

import { EbookChapterList } from "#/components/EbookChapterList";
import { ScrollingTitle } from "#/components/ScrollingTitle";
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
  /** Where the list opens, under the name; null while closed. */
  const [under, setUnder] = useState<{ top: number; center: number } | null>(
    null,
  );
  const openList = () => {
    const name = chapterRef.current?.getBoundingClientRect();
    if (name) {
      setUnder({ top: name.bottom, center: (name.left + name.right) / 2 });
    }
  };

  return (
    <div className="shrink-0 px-3 py-1">
      <div className="flex items-center gap-1">
        <Step
          icon={ChevronsLeft}
          label="Previous ebook chapter"
          disabled={!navigable || !canStep.back}
          onStep={() => onChapterStep(-1)}
        />
        <Step
          icon={ChevronLeft}
          label="Previous page"
          disabled={!navigable || !canTurn.back}
          onStep={() => onPageTurn(-1)}
        />
        {/* Takes all the space between, so the controls stay in place whatever
            the name's length. */}
        <div className="flex min-w-0 flex-1 justify-center">
          {chapters.length > 0 && (
            <button
              ref={chapterRef}
              type="button"
              onClick={openList}
              className="flex min-w-0 items-center gap-1 px-1 py-1 text-sm text-quiet transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus"
              aria-haspopup="dialog"
              aria-expanded={under !== null}
            >
              <ScrollingTitle
                text={
                  chapters.find((chapter) => chapter.id === onScreenId)
                    ?.label ?? "Ebook chapters…"
                }
              />
              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </div>
        <Step
          icon={ChevronRight}
          label="Next page"
          disabled={!navigable || !canTurn.forward}
          onStep={() => onPageTurn(1)}
        />
        <Step
          icon={ChevronsRight}
          label="Next ebook chapter"
          disabled={!navigable || !canStep.forward}
          onStep={() => onChapterStep(1)}
        />
        <button
          type="button"
          onClick={searchOpen ? onCloseSearch : onOpenSearch}
          disabled={!navigable}
          className={CONTROL}
          aria-label={searchOpen ? "Close search" : "Search book"}
        >
          {searchOpen ? (
            <X className="h-4 w-4" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </button>
      </div>
      {under && (
        <EbookChapterList
          chapters={chapters}
          onScreenId={onScreenId}
          under={under}
          onPick={navigable ? onChapterPick : undefined}
          openerRef={chapterRef}
          onClosed={() => setUnder(null)}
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
