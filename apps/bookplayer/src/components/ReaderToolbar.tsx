/**
 * Slim toolbar for the ebook panel: Chapters select, « ‹ › » chapter and page
 * steps, search open/close toggle. Deliberately free of alignment/sync
 * knowledge — its page turns, ebook chapter picks and chapter steps go up to
 * the player view, which passes them through the ebook navigation gate, and it
 * drives the search-panel open flag. Wraps onto a second row when the controls
 * don't fit, rather than squeezing them.
 */
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Search,
  X,
} from "lucide-react";

import type { EbookChapter, EbookChapterId } from "#/lib/ebook-chapters";

interface ReaderToolbarProps {
  /** The ebook chapter selector's entries, in TOC preorder. */
  chapters: ReadonlyArray<EbookChapter>;
  /** What the selector shows: the ebook chapter on screen; null shows the
   * placeholder. Display only: picking goes through `onChapterPick`. */
  onScreenId: EbookChapterId | null;
  /** Whether `«` and `»` have somewhere to go; disabled otherwise. */
  canStep: { back: boolean; forward: boolean };
  /** Whether `‹` and `›` have a page to go to; disabled otherwise. */
  canTurn: { back: boolean; forward: boolean };
  /** Whether ebook navigation is allowed (false in follow mode): otherwise
   * the selector, `«` `‹` `›` `»` and search show disabled, and the
   * selector still shows the chapter on screen. */
  navigable: boolean;
  panelOpen: boolean;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  /** Ebook navigation, through the player view's gate. */
  onPageTurn: (direction: -1 | 1) => void;
  onChapterPick: (id: EbookChapterId) => void;
  onChapterStep: (direction: -1 | 1) => void;
}

/** Native options can't be padded everywhere (iOS ignores it): nesting is
 * shown with no-break spaces, which every picker keeps. */
const CHAPTER_INDENT = "\u00a0\u00a0\u00a0";

function chapterOptionText(chapter: EbookChapter): string {
  return (
    CHAPTER_INDENT.repeat(chapter.depth) +
    (chapter.broken ? "✗ " : "") +
    chapter.label
  );
}

export function ReaderToolbar({
  chapters,
  onScreenId,
  canStep,
  canTurn,
  navigable,
  panelOpen,
  onOpenSearch,
  onCloseSearch,
  onPageTurn,
  onChapterPick,
  onChapterStep,
}: ReaderToolbarProps) {
  return (
    <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 border-b border-border bg-page px-3 py-2">
      {chapters.length > 0 && (
        <select
          aria-label="Chapters"
          // Not faint when disabled (follow mode): the name is still read.
          disabled={!navigable}
          className="max-w-36 truncate rounded bg-raised px-2 py-1 text-xs text-quiet outline-none focus-visible:ring-2 focus-visible:ring-focus sm:max-w-52"
          value={onScreenId ?? ""}
          onChange={(e) => {
            // Controlled: the selector keeps showing the chapter on screen
            // until the pick moves the page.
            const picked = chapters.find((c) => c.id === e.target.value);
            if (picked) onChapterPick(picked.id);
          }}
        >
          <option value="" disabled>
            Chapters…
          </option>
          {chapters.map((chapter) => (
            <option
              key={chapter.id}
              value={chapter.id}
              disabled={chapter.broken}
            >
              {chapterOptionText(chapter)}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        onClick={() => onChapterStep(-1)}
        disabled={!navigable || !canStep.back}
        className="p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
        aria-label="Previous chapter"
      >
        <ChevronsLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onPageTurn(-1)}
        disabled={!navigable || !canTurn.back}
        className="p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
        aria-label="Previous page"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onPageTurn(1)}
        disabled={!navigable || !canTurn.forward}
        className="p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
        aria-label="Next page"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onChapterStep(1)}
        disabled={!navigable || !canStep.forward}
        className="p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
        aria-label="Next chapter"
      >
        <ChevronsRight className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => (panelOpen ? onCloseSearch() : onOpenSearch())}
        disabled={!navigable}
        className="p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus disabled:text-faint"
        aria-label={panelOpen ? "Close search" : "Search book"}
      >
        {panelOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
      </button>
    </div>
  );
}
