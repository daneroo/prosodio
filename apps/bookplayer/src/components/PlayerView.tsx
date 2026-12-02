import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  BookOpenText,
  Columns2,
  Link2,
  Link2Off,
} from "lucide-react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { FormEvent, ReactNode } from "react";

import { epubLocatorAt } from "@prosodio/align/browser";

import {
  EMPTY_SEARCH,
  FONT_NAMES,
  NO_PAGE_TURNS,
  THEME_NAMES,
} from "#/components/EpubReader";
import { PerfMeter } from "#/components/PerfMeter";
import { ReaderToolbar } from "#/components/ReaderToolbar";
import { SearchPanel } from "#/components/SearchPanel";
import { TranscriptPanel } from "#/components/TranscriptPanel";
import {
  ebookNavigationEnabled,
  playerModeFor,
  resolveArrowKey,
  resolveEbookNavigation,
  resolveGesture,
  resolveLinkLocate,
  selectView,
  showsLinkToggle,
} from "#/lib/player-rules";
import type {
  EbookNavigation,
  Effect,
  TranscriptView,
} from "#/lib/player-rules";
import { tokenInfoAt } from "#/lib/token-info";
import {
  DEFAULT_TRAIL_PERSISTENCE_MS,
  stepTrailPersistence,
} from "#/lib/trail-persistence";
import { firstMatchedToken } from "#/lib/transcript-rows";
import { seekTargetForBookPoint, usePlayerSync } from "#/lib/player-sync";
import type { ActiveTokenInfo } from "#/lib/player-sync";
import { NO_CHAPTER_SNAPSHOT } from "#/lib/ebook-chapters";
import type {
  EbookChapterId,
  EbookChapterSnapshot,
} from "#/lib/ebook-chapters";
import { useWakeLock } from "#/lib/wake-lock";
import type { BookRow } from "#/server/library";
import type {
  FontName,
  LocateResult,
  PageTurns,
  ReaderController,
  SearchState,
  ThemeName,
  WordActivatePoint,
} from "#/components/EpubReader";

type LocateFailure = Extract<LocateResult, { ok: false }>;

const isPageVisible = () =>
  typeof document === "undefined" || document.visibilityState === "visible";

/** Global, not per-book: whether the transcript panel is shown. (The key keeps
 * its original name so stored preferences survive.) */
const ALIGN_OPEN_KEY = "bookplayer:align-open";

/** Global, not per-book: the listener's chosen transcript view. */
const TRANSCRIPT_VIEW_KEY = "bookplayer:transcript-view";

const EpubReader = lazy(() =>
  import("#/components/EpubReader").then((m) => ({ default: m.EpubReader })),
);

interface PlayerViewProps {
  book: BookRow;
  /** Seconds into the audiobook; drives the active token/cue. null while
   *  unknown (follow mode before its first tick). */
  audioPosition: number | null;
  /** Moves the audio position (transcript panel click, reverse sync). Absent
   *  in follow mode: audiobookshelf owns playback. Its presence is what makes
   *  this local mode. */
  onSeek?: (sec: number) => void;
  /** Skips the audio by seconds, for the arrow keys while the audio has
   *  them. Absent in follow mode. */
  onSkip?: (seconds: number) => void;
  /** Bottom bar content, owned by the player that renders this view. */
  bottomBar: ReactNode;
}

// Shared player view, three bands: single-row top bar, dominant ebook panel
// (plus the transcript panel), and the bottom bar its caller supplies.
export function PlayerView({
  book,
  audioPosition,
  onSeek,
  onSkip,
  bottomBar,
}: PlayerViewProps) {
  // Screen stays awake on both player screens: always on, no setting.
  useWakeLock();
  const [controller, setController] = useState<ReaderController | null>(null);
  const [chapterSnapshot, setChapterSnapshot] =
    useState<EbookChapterSnapshot>(NO_CHAPTER_SNAPSHOT);
  const [pageTurns, setPageTurns] = useState<PageTurns>(NO_PAGE_TURNS);
  const [searchState, setSearchState] = useState<SearchState>(EMPTY_SEARCH);
  // Reading theme/font (plan T2): fed by EpubReader's onThemeChange/
  // onFontChange (fired once on init with the localStorage-derived value,
  // and again on every setTheme/setFont), same shape as chapters/controller
  // above. "default"/"iowan" are placeholder initial values only — the real
  // first-paint-correct value comes from the init callback, same reasoning
  // as EpubReader's own lazy initializers (design §4, §6 decision 3).
  const [theme, setTheme] = useState<ThemeName>("default");
  const [font, setFont] = useState<FontName>("iowan");
  // Same shape for the trail persistence: the real value arrives from
  // EpubReader's init callback.
  const [trailPersistenceMs, setTrailPersistenceMs] = useState(
    DEFAULT_TRAIL_PERSISTENCE_MS,
  );
  // Performance meter: off on every load, so it never runs by accident.
  const [perfOn, setPerfOn] = useState(false);
  const cycleTheme = useCallback(() => {
    // `?? "default"` is defensive only (noUncheckedIndexedAccess): `theme`
    // always came from THEME_NAMES itself, so the modulo index is always in
    // range.
    const next =
      THEME_NAMES[(THEME_NAMES.indexOf(theme) + 1) % THEME_NAMES.length] ??
      "default";
    controller?.setTheme(next);
  }, [controller, theme]);
  const cycleFont = useCallback(() => {
    const next =
      FONT_NAMES[(FONT_NAMES.indexOf(font) + 1) % FONT_NAMES.length] ?? "iowan";
    controller?.setFont(next);
  }, [controller, font]);
  const changeTrailPersistence = useCallback(
    (direction: 1 | -1) => {
      controller?.setTrailPersistence(
        stepTrailPersistence(trailPersistenceMs, direction),
      );
    },
    [controller, trailPersistenceMs],
  );
  const [panelOpen, setPanelOpen] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [readerError, setReaderError] = useState<string | null>(null);
  const [locateFailure, setLocateFailure] = useState<LocateFailure | null>(
    null,
  );
  // Reverse-sync refusal notice (plan S4/S5): transient, auto-dismissing —
  // lighter-weight than locateFailure since it's shown regardless of whether
  // the transcript panel is open.
  const [reverseSyncNotice, setReverseSyncNotice] = useState<string | null>(
    null,
  );
  const reverseSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  useEffect(
    () => () => {
      if (reverseSyncTimerRef.current)
        clearTimeout(reverseSyncTimerRef.current);
    },
    [],
  );
  const showNotice = useCallback((message: string) => {
    if (reverseSyncTimerRef.current) clearTimeout(reverseSyncTimerRef.current);
    setReverseSyncNotice(message);
    reverseSyncTimerRef.current = setTimeout(
      () => setReverseSyncNotice(null),
      2500,
    );
  }, []);
  // Transcript panel: default on (plan D3) whenever both sides exist.
  const canAlign = book.hasEpub && book.hasVtt;
  const [alignOpen, setAlignOpen] = useState(canAlign);
  // A VTT without an EPUB: the panel is the main area, always shown, no toggle.
  const transcriptOnly = book.hasVtt && !book.hasEpub;
  // Persisted globally (a layout preference, like the reader theme). Read
  // after mount, not in the initializer: the server can't see localStorage,
  // so reading it during render would mismatch hydration.
  useEffect(() => {
    try {
      const stored = localStorage.getItem(ALIGN_OPEN_KEY);
      if (stored !== null) setAlignOpen(stored === "1");
    } catch {
      /* persistence is best-effort */
    }
  }, []);
  const toggleAlign = useCallback(() => {
    const next = !alignOpen;
    setAlignOpen(next);
    try {
      localStorage.setItem(ALIGN_OPEN_KEY, next ? "1" : "0");
    } catch {
      /* persistence is best-effort */
    }
  }, [alignOpen]);
  // The listener's view choice, a global preference (like the panel's open
  // state above, read after mount). The view actually shown comes from the
  // player rules; a fallback to the cues view never overwrites this.
  const [viewChoice, setViewChoice] = useState<TranscriptView>("alignment");
  useEffect(() => {
    try {
      const stored = localStorage.getItem(TRANSCRIPT_VIEW_KEY);
      if (stored === "alignment" || stored === "cues") setViewChoice(stored);
    } catch {
      /* persistence is best-effort */
    }
  }, []);
  // Link (plan D6, there "reader follow"): while linked, the ebook panel
  // keeps the active matched token in view; any manual ebook navigation
  // unlinks it.
  const [linked, setLinked] = useState(canAlign);
  const lastLocatedSeqRef = useRef(-1);
  // Sync core (plan player-sync-core, S1): owns the artifact fetch/prepare
  // pass and derives the active token/cue from the audio position —
  // independent of whether the transcript panel is mounted (S2), so the link
  // works with it closed.
  const sync = usePlayerSync(book.id, audioPosition, canAlign);
  const viewSelection = selectView({
    stored: viewChoice,
    hasEpub: book.hasEpub,
    alignment: sync.status,
  });
  // The toggle shows only when both views are possible, so the view shown is
  // the stored choice; flipping it stores the other one.
  const toggleView = useCallback(() => {
    const next: TranscriptView =
      viewSelection.view === "alignment" ? "cues" : "alignment";
    setViewChoice(next);
    try {
      localStorage.setItem(TRANSCRIPT_VIEW_KEY, next);
    } catch {
      /* persistence is best-effort */
    }
  }, [viewSelection.view]);

  const submitSearch = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      void controller?.search(queryInput);
    },
    [controller, queryInput],
  );

  const closeSearch = useCallback(() => {
    setPanelOpen(false);
    setQueryInput("");
    controller?.clearSearch();
  }, [controller]);

  const showResults = useCallback(() => {
    setSearchState((s) => ({ ...s, activeIndex: null }));
  }, []);

  // "Show in book": resolve the token's EPUB locator against the prepared
  // artifact and resolve it to a Range entirely in the browser (plan D7) — no
  // server round-trip.
  const showInBook = useCallback(
    (token: ActiveTokenInfo) => {
      if (!controller || !sync.prepared || token.epubSeq === null) return;
      const located = epubLocatorAt(sync.prepared.artifact.epub, token.epubSeq);
      if (!located) return;
      const { spineHref, segPaths, segTextLen, loc } = located;
      const locator = {
        spineHref,
        segPaths,
        segTextLen,
        loc,
        expectedRaw: token.raw,
      };
      void controller
        .locate(locator)
        .then((result) => {
          // Overtaken by a newer locate: it reports, not this one.
          if (result.ok && "superseded" in result) return;
          if (result.ok) {
            setLocateFailure(null);
          } else {
            setLocateFailure(result);
          }
        })
        .catch((error) => {
          const result: LocateFailure = {
            ok: false,
            reason: "unexpected-error",
            locator,
            details: { error },
          };
          console.warn("[EPUB locate failed]", result);
          setLocateFailure(result);
        });
    },
    [controller, sync.prepared],
  );

  const mode = playerModeFor(onSeek !== undefined);
  // Follow mode: the ebook stays on what the other client plays. Its
  // navigation controls show disabled and the link toggle hides.
  const navigable = ebookNavigationEnabled(mode);

  // Carries out the effects the player rules resolve for a gesture. `target`
  // is what the gesture points at: a seek time and/or a token to show, or the
  // ebook navigation's own move.
  const carryOut = useCallback(
    (
      effects: ReadonlyArray<Effect>,
      target: {
        seekSec?: number;
        token?: ActiveTokenInfo | null;
        navigate?: () => void;
      },
    ) => {
      for (const effect of effects) {
        switch (effect.kind) {
          case "seek":
            if (target.seekSec !== undefined) onSeek?.(target.seekSec);
            break;
          case "show-in-ebook":
            if (target.token) showInBook(target.token);
            break;
          case "link":
            setLinked(true);
            break;
          case "unlink":
            setLinked(false);
            break;
          case "navigate-ebook":
            target.navigate?.();
            break;
          case "notice":
            showNotice(effect.message);
            break;
          case "nothing":
            break;
        }
      }
    },
    [onSeek, showInBook, showNotice],
  );

  // The one gate for ebook navigation: every control, key and link in the
  // text hands over its move (null when it leads nowhere), and the rules
  // decide whether it unlinks and whether it happens at all.
  const navigateEbook = useCallback(
    (navigation: EbookNavigation, move: (() => void) | null) =>
      carryOut(
        resolveEbookNavigation({
          navigation,
          mode,
          hasDestination: move !== null,
        }),
        { navigate: move ?? undefined },
      ),
    [carryOut, mode],
  );
  // The reader answers at the press whether a turn or a step has somewhere
  // to go, from the page it displays: a move with none never unlinks.
  const turnPage = useCallback(
    (direction: -1 | 1) =>
      navigateEbook(
        "page-turn",
        controller?.canTurnPage(direction)
          ? () => (direction < 0 ? controller.prev() : controller.next())
          : null,
      ),
    [controller, navigateEbook],
  );
  const pickChapter = useCallback(
    (id: EbookChapterId) => {
      const chapter = chapterSnapshot.chapters.find((c) => c.id === id);
      navigateEbook(
        "chapter-pick",
        controller && chapter && !chapter.broken
          ? () => controller.goToChapter(id)
          : null,
      );
    },
    [chapterSnapshot, controller, navigateEbook],
  );
  // « and »: the reader works out the destination from the displayed page.
  const stepChapter = useCallback(
    (direction: -1 | 1) =>
      navigateEbook(
        "chapter-step",
        controller?.canStepChapter(direction)
          ? () => controller.stepChapter(direction)
          : null,
      ),
    [controller, navigateEbook],
  );
  // A link in the book's text, intercepted by the ebook panel: its display
  // target, or null when its file doesn't exist.
  const followTextLink = useCallback(
    (target: string | null) =>
      navigateEbook(
        "text-link",
        controller && target !== null ? () => controller.goTo(target) : null,
      ),
    [controller, navigateEbook],
  );
  // Who has the arrow keys. The ebook panel gets them from a click, tap or
  // focus inside it (its text, toolbar, search) and gives them back to the
  // audio on one anywhere else in the page; nothing yet means the audio.
  // Kept as state, not read from document.activeElement: epub.js replaces
  // its frame on every section change, which drops the focus to the body
  // without any event.
  const ebookPanelRef = useRef<HTMLDivElement>(null);
  const [ebookHasKeys, setEbookHasKeys] = useState(false);
  const ebookHasKeysRef = useRef(false);
  const giveKeysToEbook = useCallback((has: boolean) => {
    ebookHasKeysRef.current = has;
    setEbookHasKeys(has);
  }, []);
  useEffect(() => {
    const onHostFocus = (event: Event) =>
      giveKeysToEbook(
        event.target instanceof Node &&
          ebookPanelRef.current?.contains(event.target) === true,
      );
    document.addEventListener("pointerdown", onHostFocus, true);
    document.addEventListener("focusin", onHostFocus, true);
    return () => {
      document.removeEventListener("pointerdown", onHostFocus, true);
      document.removeEventListener("focusin", onHostFocus, true);
    };
  }, [giveKeysToEbook]);
  // A press in the page or inside the EPUB's frame: it reaches exactly one
  // of the two documents, and this one dispatcher acts on it once, as a page
  // turn or as an audio skip.
  const dispatchArrowKey = useCallback(
    (event: KeyboardEvent, fromFrame: boolean) => {
      const target = event.target as Partial<HTMLElement> | null;
      const action = resolveArrowKey({
        key: event.key,
        shift: event.shiftKey,
        otherModifier: event.altKey || event.ctrlKey || event.metaKey,
        inField:
          target?.closest?.("input, textarea, select") != null ||
          target?.isContentEditable === true,
        ebookHasKeys: fromFrame || ebookHasKeysRef.current,
      });
      if (action.kind === "page-turn") {
        event.preventDefault();
        turnPage(action.direction);
      } else if (action.kind === "chapter-step") {
        event.preventDefault();
        stepChapter(action.direction);
      } else if (action.kind === "audio-skip" && onSkip) {
        event.preventDefault();
        onSkip(action.seconds);
      }
    },
    [turnPage, stepChapter, onSkip],
  );
  useEffect(() => {
    const onHostKey = (event: KeyboardEvent) => dispatchArrowKey(event, false);
    window.addEventListener("keydown", onHostKey);
    return () => window.removeEventListener("keydown", onHostKey);
  }, [dispatchArrowKey]);
  const onFrameKeyDown = useCallback(
    (event: KeyboardEvent) => {
      giveKeysToEbook(true);
      dispatchArrowKey(event, true);
    },
    [dispatchArrowKey, giveKeysToEbook],
  );
  const onFramePointerDown = useCallback(
    () => giveKeysToEbook(true),
    [giveKeysToEbook],
  );

  const tokenInfo = useCallback(
    (seq: number): ActiveTokenInfo | null =>
      sync.prepared ? tokenInfoAt(sync.prepared, seq) : null,
    [sync.prepared],
  );

  // Transcript panel gestures: the rules decide, this carries out.
  const onCueClick = useCallback(
    (cueIndex: number) => {
      const prepared = sync.prepared;
      if (!prepared) return;
      const seq = firstMatchedToken(prepared, cueIndex);
      carryOut(
        resolveGesture({
          gesture: "row-click",
          mode,
          view: "alignment",
          wordMatched: seq !== null,
        }),
        {
          seekSec: prepared.artifact.vtt.cues.startSec[cueIndex] ?? 0,
          token: seq === null ? null : tokenInfo(seq),
        },
      );
    },
    [sync.prepared, mode, carryOut, tokenInfo],
  );
  const onWordClick = useCallback(
    (seq: number) => {
      const prepared = sync.prepared;
      if (!prepared) return;
      const token = tokenInfo(seq);
      carryOut(
        resolveGesture({
          gesture: "word-click",
          mode,
          view: "alignment",
          wordMatched: token?.epubSeq != null,
        }),
        { seekSec: prepared.tokenStart[seq], token },
      );
    },
    [sync.prepared, mode, carryOut, tokenInfo],
  );

  const onCuesRowClick = useCallback(
    (startSec: number) =>
      carryOut(
        resolveGesture({
          gesture: "row-click",
          mode,
          view: "cues",
          wordMatched: false,
        }),
        { seekSec: startSec },
      ),
    [mode, carryOut],
  );

  // Reverse-sync gesture (plan S4): double-click a word in the reader ->
  // seek the audio there. Play/pause state is untouched — only position
  // moves. The seek does NOT unlink: it re-syncs playback, and resetting
  // lastLocatedSeqRef makes the link effect (below) re-locate from the new
  // position on the very next token transition instead of treating
  // it as already shown.
  const onWordActivate = useCallback(
    (point: WordActivatePoint) => {
      const effects = resolveGesture({
        gesture: "ebook-double-click",
        mode,
        view: "alignment",
        wordMatched: true,
      });
      // Follow mode: the rules say notice, not seek.
      if (!effects.some((effect) => effect.kind === "seek")) {
        carryOut(effects, {});
        return;
      }
      if (!sync.prepared) return;
      const target = seekTargetForBookPoint(sync.prepared, point);
      if ("error" in target) {
        const message =
          target.error === "no-match-forward"
            ? "word not in the alignment (no match ahead)"
            : "couldn't resolve the clicked word";
        showNotice(message);
        return;
      }
      // Seek a hair INTO the token, not exactly onto its boundary: the media
      // element quantizes currentTime and can read back just below the set
      // value, which would make activeTokenAt resolve the PREVIOUS token (the
      // consistent off-by-one-word Daniel observed in P2.6).
      carryOut(effects, { seekSec: target.timeSec + 0.02 });
      lastLocatedSeqRef.current = -1;
    },
    [sync.prepared, mode, carryOut, showNotice],
  );

  // Jumping to a specific result index is shared by the full result list
  // (a fresh pick unlinks, like any ebook navigation) and the collapsed
  // mini-pager (prev/next within an already-chosen result leaves the link
  // as-is — it's just paging the same match, not a new navigation).
  const gotoResult = useCallback(
    (index: number, opts?: { unlink?: boolean }) =>
      navigateEbook(
        opts?.unlink ? "search-result" : "search-step",
        controller && searchState.results[index]
          ? () => controller.gotoResult(index)
          : null,
      ),
    [controller, navigateEbook, searchState.results],
  );

  // Whether the page is visible. Hiding forgets the last located word, so
  // the return locates the active word once, through the link effect below.
  const [pageVisible, setPageVisible] = useState(isPageVisible);
  useEffect(() => {
    const onVisibilityChange = () => {
      const visible = isPageVisible();
      if (!visible) lastLocatedSeqRef.current = -1;
      setPageVisible(visible);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  // Token transitions drive the link independently of whether the
  // transcript panel is mounted — `sync.activeToken` is derived in this view
  // regardless of TranscriptPanel (plan player-sync-core, S2). `alignOpen`
  // must NOT gate this effect. The player rules decide: not while hidden, not
  // before the reader and artifact are ready (follow mode knows its audio
  // position on mount, before the EPUB has loaded), and not the same word
  // twice.
  useEffect(() => {
    const token = sync.activeToken;
    const effects = resolveLinkLocate({
      linked,
      pageVisible,
      ready: controller !== null && sync.prepared !== null,
      activeSeq: token?.epubSeq ?? null,
      lastLocatedSeq: lastLocatedSeqRef.current,
    });
    if (!token || !effects.some((effect) => effect.kind === "show-in-ebook")) {
      return;
    }
    lastLocatedSeqRef.current = token.epubSeq ?? -1;
    showInBook(token);
  }, [
    sync.activeToken,
    sync.prepared,
    controller,
    linked,
    pageVisible,
    showInBook,
  ]);

  // Re-linking locates the current token immediately rather than
  // waiting for the next transition.
  const toggleLink = useCallback(() => {
    if (linked) {
      setLinked(false);
      return;
    }
    const latest = sync.activeToken;
    if (latest && latest.epubSeq !== null) {
      lastLocatedSeqRef.current = latest.epubSeq;
    }
    carryOut(
      resolveGesture({
        gesture: "relink",
        mode,
        view: "alignment",
        wordMatched: latest?.epubSeq != null,
      }),
      { token: latest },
    );
  }, [linked, sync.activeToken, mode, carryOut]);

  // Header toggles: one string serves as both the accessible name and the
  // hover tooltip, and names the action a click performs.
  const LinkIcon = linked ? Link2 : Link2Off;
  const linkLabel = linked
    ? "Unlink ebook from audio"
    : "Move ebook to audio position";
  const transcriptPanel = (
    <TranscriptPanel
      bookId={book.id}
      view={viewSelection.view}
      showToggle={viewSelection.toggle}
      onToggleView={toggleView}
      prepared={sync.prepared}
      status={sync.status}
      audioPosition={audioPosition}
      activeTokenSeq={sync.activeTokenSeq}
      activeCueIndex={sync.activeCueIndex}
      canSeek={onSeek !== undefined}
      onCueClick={onCueClick}
      onWordClick={onWordClick}
      onCuesRowClick={onCuesRowClick}
      locateFailure={locateFailure}
    />
  );
  const alignLabel = alignOpen
    ? "Hide transcript panel"
    : "Show transcript panel";

  return (
    <div className="flex h-dvh flex-col bg-slate-900 text-white">
      {/* Top bar: navigation + book identity + link/alignment/lab toggles.
          Reader controls (Chapters/pager/search) live with the ebook panel
          below (plan player-sync-core T2.4). */}
      <header className="relative z-10 flex shrink-0 items-center gap-2 border-b border-slate-700 bg-slate-900 px-3 py-2">
        {/* Performance meter (gauge toggle in the reader toolbar): centred
            here, outside the ebook panel it measures. */}
        {perfOn && <PerfMeter />}
        <Link
          to="/"
          className="shrink-0 p-1 text-slate-400 transition-colors hover:text-white"
          aria-label="Back to library"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <span className="min-w-0 truncate text-sm font-medium">
          {book.title}
        </span>
        {book.author && (
          <span className="hidden min-w-0 truncate text-xs text-slate-500 sm:inline">
            — {book.author}
          </span>
        )}
        <div className="flex-1" />
        {canAlign && showsLinkToggle(mode) && (
          <button
            type="button"
            onClick={toggleLink}
            className={`p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              linked ? "text-cyan-400" : "text-slate-400"
            }`}
            aria-label={linkLabel}
            aria-pressed={linked}
            title={linkLabel}
          >
            <LinkIcon className="h-4 w-4" />
          </button>
        )}
        {canAlign && (
          <button
            type="button"
            onClick={toggleAlign}
            className={`p-1 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              alignOpen ? "text-cyan-400" : "text-slate-400"
            }`}
            aria-label={alignLabel}
            aria-pressed={alignOpen}
            title={alignLabel}
          >
            <Columns2 className="h-4 w-4" />
          </button>
        )}
        {canAlign && import.meta.env.DEV && (
          <a
            href={`/lab/locate/${book.id}`}
            className="p-1 text-xs text-slate-400 transition-colors hover:text-slate-300"
            title="Locate-coverage sweep (lab)"
          >
            lab
          </a>
        )}
      </header>

      {/* Reverse-sync refusal notice (plan S4/S5): transient, centered under
          the top bar; auto-dismisses via reverseSyncTimerRef above. */}
      {reverseSyncNotice && (
        <div className="pointer-events-none absolute inset-x-0 top-12 z-20 flex justify-center">
          <div className="rounded-full border border-slate-700 bg-slate-900/95 px-3 py-1 text-xs text-rose-300 shadow-xl backdrop-blur-sm">
            {reverseSyncNotice}
          </div>
        </div>
      )}

      {/* Ebook panel — the dominant surface. */}
      <main className="min-h-0 flex-1">
        {transcriptOnly ? (
          transcriptPanel
        ) : !book.hasEpub ? (
          <div className="flex h-full items-center justify-center p-8">
            <div className="text-center">
              <BookOpenText className="mx-auto mb-3 h-12 w-12 text-slate-600" />
              <p className="text-sm text-slate-400">
                No EPUB for this title — audio-only book.
              </p>
            </div>
          </div>
        ) : (
          // Transcript split (plan D3): desktop side-by-side 50/50, mobile
          // stacks vertically; closed = full-band reader (EpubReader's
          // ResizeObserver re-paginates on toggle). The ebook panel is a
          // flex column: ReaderToolbar on top, then the reader fills the
          // rest; SearchPanel is anchored to the content area below the
          // toolbar (plan player-sync-core T2.4) so it belongs visually to
          // the reader instead of the whole page.
          <div className="flex h-full min-h-0 flex-col sm:flex-row">
            <div
              ref={ebookPanelRef}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            >
              {/* The ebook panel has the arrow keys: a quiet outline, drawn
                  over everything so the frame and toolbar can't cover it. */}
              {ebookHasKeys && navigable && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 z-30 border border-cyan-500/40"
                />
              )}
              <ReaderToolbar
                chapters={chapterSnapshot.chapters}
                onScreenId={chapterSnapshot.onScreenId}
                canStep={chapterSnapshot.canStep}
                canTurn={pageTurns}
                navigable={navigable}
                panelOpen={panelOpen}
                onOpenSearch={() => setPanelOpen(true)}
                onCloseSearch={closeSearch}
                onPageTurn={turnPage}
                onChapterPick={pickChapter}
                onChapterStep={stepChapter}
                theme={theme}
                onCycleTheme={cycleTheme}
                font={font}
                onCycleFont={cycleFont}
                trailPersistenceMs={trailPersistenceMs}
                onStepTrailPersistence={changeTrailPersistence}
                perfOn={perfOn}
                onTogglePerf={() => setPerfOn((on) => !on)}
              />
              <div className="relative min-h-0 flex-1">
                {readerError ? (
                  // The error stays inside the ebook panel: a usable
                  // transcript panel beside it remains available.
                  <div className="flex h-full items-center justify-center p-8">
                    <div className="text-center">
                      <p className="mb-1 text-sm text-red-400">
                        Unable to load EPUB
                      </p>
                      <p className="text-xs text-slate-500">{readerError}</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <Suspense
                      fallback={
                        <div className="flex h-full items-center justify-center">
                          <p className="animate-pulse text-sm text-slate-400">
                            Loading EPUB…
                          </p>
                        </div>
                      }
                    >
                      <EpubReader
                        bookId={book.id}
                        epubUrl={`/api/epub/${book.id}`}
                        onController={setController}
                        onChapterSnapshot={setChapterSnapshot}
                        onPageTurns={setPageTurns}
                        onSearchState={setSearchState}
                        onError={setReaderError}
                        onWordActivate={canAlign ? onWordActivate : undefined}
                        onTextLink={followTextLink}
                        onFrameKeyDown={onFrameKeyDown}
                        onFramePointerDown={onFramePointerDown}
                        onSwipe={turnPage}
                        onThemeChange={setTheme}
                        onFontChange={setFont}
                        onTrailPersistenceChange={setTrailPersistenceMs}
                      />
                    </Suspense>
                    <SearchPanel
                      panelOpen={panelOpen}
                      searchState={searchState}
                      queryInput={queryInput}
                      onQueryInput={setQueryInput}
                      onSubmit={submitSearch}
                      onClose={closeSearch}
                      onGotoResult={gotoResult}
                      onShowResults={showResults}
                    />
                  </>
                )}
              </div>
            </div>
            {canAlign && alignOpen && (
              <div className="min-h-0 min-w-0 flex-1 border-t border-slate-700 sm:border-l sm:border-t-0">
                {transcriptPanel}
              </div>
            )}
          </div>
        )}
      </main>

      {bottomBar}
    </div>
  );
}
