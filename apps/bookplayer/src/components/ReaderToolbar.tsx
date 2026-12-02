/**
 * Slim toolbar for the ebook panel (plan player-sync-core T2.4): theme
 * cycle, font cycle, Chapters select, « ‹ › » chapter and page steps, search open/close
 * toggle (plan T2 adds the first two). Colocated with the EPUB view instead
 * of the global top bar so the ebook panel is self-contained. Deliberately
 * free of alignment/sync knowledge — its page turns, ebook chapter picks
 * and chapter steps go up to the player view, which passes them through the ebook navigation
 * gate, and it drives the search-panel open flag; the player view owns the theme/font state and
 * cycling logic too (this component just renders current state and calls
 * the cycle callbacks — same "dumb" contract, design §6 decision 7). The
 * trail persistence stepper follows the same contract. Wraps onto a second
 * row when the controls don't fit, rather than squeezing them.
 */
import {
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Footprints,
  Gauge,
  Minus,
  Moon,
  Plus,
  Search,
  Sun,
  Type,
  X,
} from "lucide-react";

import { FONT_LABELS } from "#/components/EpubReader";
import { MAX_TRAIL_PERSISTENCE_MS } from "#/lib/trail-persistence";
import type { FontName, ThemeName } from "#/components/EpubReader";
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
  /** Current reading theme (plan T2) — book default -> light -> dark. */
  theme: ThemeName;
  onCycleTheme: () => void;
  /** Current reading font (plan T2) — Iowan -> Charter -> Georgia. */
  font: FontName;
  onCycleFont: () => void;
  /** Trail persistence in ms; 0 means no word trail. */
  trailPersistenceMs: number;
  onStepTrailPersistence: (direction: 1 | -1) => void;
  /** Whether the performance meter is on; off on every load. */
  perfOn: boolean;
  onTogglePerf: () => void;
}

// Icon + label per theme state (design §6 decision 7): the icon alone shows
// state at a glance (matches the link/align toggle idiom in PlayerView.tsx),
// the aria-label spells it out for accessibility. Daniel is on an iPad with
// no tooltip, so both need to carry the state, not just the icon.
const THEME_DISPLAY: Record<
  ThemeName,
  { Icon: typeof BookOpenText; label: string }
> = {
  default: { Icon: BookOpenText, label: "Reading theme: book default" },
  light: { Icon: Sun, label: "Reading theme: light" },
  dark: { Icon: Moon, label: "Reading theme: dark" },
};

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
  theme,
  onCycleTheme,
  font,
  onCycleFont,
  trailPersistenceMs,
  onStepTrailPersistence,
  perfOn,
  onTogglePerf,
}: ReaderToolbarProps) {
  const { Icon: ThemeIcon, label: themeLabel } = THEME_DISPLAY[theme];
  const trailPersistenceText =
    trailPersistenceMs === 0 ? "off" : `${trailPersistenceMs}ms`;
  return (
    <div className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 border-b border-slate-700 bg-slate-900 px-3 py-2">
      <button
        type="button"
        onClick={onTogglePerf}
        className={`p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 ${
          perfOn ? "text-cyan-400" : "text-slate-400"
        }`}
        aria-label={perfOn ? "Performance meter: on" : "Performance meter: off"}
        aria-pressed={perfOn}
      >
        <Gauge className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onCycleTheme}
        className={`p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 ${
          theme === "default" ? "text-slate-400" : "text-cyan-400"
        }`}
        aria-label={`${themeLabel} — tap to cycle`}
      >
        <ThemeIcon className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={onCycleFont}
        disabled={theme === "default"}
        className="flex items-center gap-1 p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label={
          theme === "default"
            ? "Reading font: the book's own — pick light or dark to override it"
            : `Reading font: ${FONT_LABELS[font]} — tap to cycle`
        }
      >
        <Type className="h-4 w-4" />
        {/* Under book default no font override is applied (design §6
            decision 2), so showing the stored face would claim something the
            page isn't doing — say "Book" and disable the control instead. The
            stored preference is untouched and comes back on light/dark. */}
        <span className="text-xs">
          {theme === "default" ? "Book" : FONT_LABELS[font]}
        </span>
      </button>
      <div
        role="group"
        className="flex items-center text-slate-400"
        aria-label={
          trailPersistenceMs === 0
            ? "Trail persistence: off"
            : `Trail persistence: ${trailPersistenceMs} ms`
        }
      >
        <Footprints className="h-4 w-4" aria-hidden />
        <button
          type="button"
          onClick={() => onStepTrailPersistence(-1)}
          disabled={trailPersistenceMs <= 0}
          className="touch-manipulation p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
          aria-label="Shorter trail persistence"
        >
          <Minus className="h-3 w-3" />
        </button>
        <span className="w-11 text-center text-xs tabular-nums">
          {trailPersistenceText}
        </span>
        <button
          type="button"
          onClick={() => onStepTrailPersistence(1)}
          disabled={trailPersistenceMs >= MAX_TRAIL_PERSISTENCE_MS}
          className="touch-manipulation p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
          aria-label="Longer trail persistence"
        >
          <Plus className="h-3 w-3" />
        </button>
      </div>
      {chapters.length > 0 && (
        <select
          aria-label="Chapters"
          disabled={!navigable}
          className="max-w-36 truncate rounded bg-slate-700 px-2 py-1 text-xs text-slate-300 outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:bg-slate-800 disabled:text-slate-400 sm:max-w-52"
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
        className="p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label="Previous chapter"
      >
        <ChevronsLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onPageTurn(-1)}
        disabled={!navigable || !canTurn.back}
        className="p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label="Previous page"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onPageTurn(1)}
        disabled={!navigable || !canTurn.forward}
        className="p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label="Next page"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onChapterStep(1)}
        disabled={!navigable || !canStep.forward}
        className="p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label="Next chapter"
      >
        <ChevronsRight className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => (panelOpen ? onCloseSearch() : onOpenSearch())}
        disabled={!navigable}
        className="p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 disabled:text-slate-600 disabled:hover:text-slate-600"
        aria-label={panelOpen ? "Close search" : "Search book"}
      >
        {panelOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
      </button>
    </div>
  );
}
