/**
 * Transcript panel: lists the cues beside the ebook panel and follows the
 * audio position, in one of two views. The alignment view annotates each cue
 * with how its words matched the ebook (matched/unmatched words, gap notes,
 * show-in-ebook; plan thoughts/plans/bookplayer-align-refine-model.md, T4.2);
 * the cues view lists the cues as the VTT has them. Both share one row shape
 * (time column + cue text). Which view shows, and what a click does, are the
 * player rules' business (lib/player-rules.ts, carried out by PlayerView);
 * this component only builds rows and renders. A pure subscriber (plan
 * thoughts/plans/player-sync-core.md, S2): PlayerView's usePlayerSync hook owns
 * the artifact fetch/prepare and the active-token/cue derivation.
 */
import { useEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";

import { useVirtualizer } from "@tanstack/react-virtual";
import { Captions, Highlighter } from "lucide-react";

import { formatDuration } from "#/lib/browse";
import type { PreparedAlignment } from "#/lib/alignment-client";
import { activeCueIndex } from "#/lib/cues";
import { playerModeFor, resolveGesture } from "#/lib/player-rules";
import type { TranscriptView } from "#/lib/player-rules";
import type { PlayerSync } from "#/lib/player-sync";
import { useTranscriptLoad } from "#/lib/transcript-load";
import {
  anchorCueIndex,
  anchorRowIndex,
  buildAlignmentRows,
  buildCueSegments,
  buildCuesRows,
  cuesFromArtifact,
} from "#/lib/transcript-rows";
import type { AlignmentRow, Cue } from "#/lib/transcript-rows";
import type { LocateResult } from "#/components/EpubReader";

type LocateFailure = Extract<LocateResult, { ok: false }>;

interface TranscriptPanelProps {
  bookId: string;
  /** The view to show (chosen by the player rules). */
  view: TranscriptView;
  /** Whether both views are possible, so the view toggle shows. */
  showToggle: boolean;
  onToggleView: () => void;
  prepared: PreparedAlignment | null;
  status: PlayerSync["status"];
  /** Seconds into the audiobook; null while unknown. Drives the cues view's
   * active cue and anchors the scroll position across views. */
  audioPosition: number | null;
  activeTokenSeq: number;
  activeCueIndex: number;
  /** Whether clicks can move the audio (local mode); only affects the word
   * tooltip. What a click does is decided by the player rules. */
  canSeek: boolean;
  /** Alignment view: a cue row was clicked. */
  onCueClick: (cueIndex: number) => void;
  onWordClick: (tokenSeq: number) => void;
  /** Cues view: a cue row was clicked. */
  onCuesRowClick: (startSec: number) => void;
  /** Last failed EPUB link/show-in-book attempt; rendered as a status hint. */
  locateFailure?: LocateFailure | null;
}

export function TranscriptPanel({
  bookId,
  view,
  showToggle,
  onToggleView,
  prepared,
  status,
  audioPosition,
  activeTokenSeq,
  activeCueIndex: alignedCueIndex,
  canSeek,
  onCueClick,
  onWordClick,
  onCuesRowClick,
  locateFailure,
}: TranscriptPanelProps) {
  // The artifact's cues when ready; otherwise the cues view loads its own.
  const artifactCues = useMemo(
    () => (prepared ? cuesFromArtifact(prepared) : null),
    [prepared],
  );
  const alignmentShown = view === "alignment" && prepared !== null;

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-slate-900/60"
      data-testid="transcript-panel"
    >
      <Header
        view={alignmentShown ? "alignment" : "cues"}
        showToggle={showToggle}
        onToggleView={onToggleView}
        prepared={alignmentShown ? prepared : null}
        locateFailure={locateFailure}
      />
      {alignmentShown && artifactCues ? (
        <AlignmentView
          prepared={prepared}
          cues={artifactCues}
          audioPosition={audioPosition}
          activeTokenSeq={activeTokenSeq}
          activeCueIndex={alignedCueIndex}
          canSeek={canSeek}
          onCueClick={onCueClick}
          onWordClick={onWordClick}
        />
      ) : artifactCues ? (
        <CuesView
          cues={artifactCues}
          audioPosition={audioPosition}
          canSeek={canSeek}
          onCuesRowClick={onCuesRowClick}
        />
      ) : (
        <LoadedCuesView
          bookId={bookId}
          alignmentStatus={status}
          audioPosition={audioPosition}
          canSeek={canSeek}
          onCuesRowClick={onCuesRowClick}
        />
      )}
    </div>
  );
}

function Header({
  view,
  showToggle,
  onToggleView,
  prepared,
  locateFailure,
}: {
  view: TranscriptView;
  showToggle: boolean;
  onToggleView: () => void;
  prepared: PreparedAlignment | null;
  locateFailure?: LocateFailure | null;
}) {
  const ViewIcon = view === "alignment" ? Highlighter : Captions;
  // One string is both the accessible name and the tooltip, and names the
  // action a click performs.
  const toggleLabel =
    view === "alignment" ? "Show cues view" : "Show alignment view";
  const metrics = prepared?.artifact.match.metrics;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-slate-700 px-3 py-1.5 text-[11px] text-slate-500">
      {showToggle && (
        <button
          type="button"
          onClick={onToggleView}
          className="-my-1 -ml-1 p-1 text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-cyan-500"
          aria-label={toggleLabel}
          title={toggleLabel}
        >
          <ViewIcon className="h-3.5 w-3.5" />
        </button>
      )}
      {prepared && metrics && (
        <>
          {locateFailure && (
            <span
              className="font-medium text-locate-error"
              title={`EPUB location failed: ${locateFailure.reason}. Open the console for details.`}
            >
              ✕ location
            </span>
          )}
          <span className="tabular-nums">
            <span title="VTT words matched to the ebook">
              {percent(metrics.vttCoverage)} matched
            </span>
            {" · "}
            {metrics.spanCount} spans
          </span>
          {prepared.artifact.source.vttTiming === "interpolated" && (
            <span className="text-slate-600">interpolated</span>
          )}
        </>
      )}
    </div>
  );
}

/** Cues view for a book whose alignment isn't ready: loads the transcript
 * itself (server function), so it works with no EPUB and while the alignment
 * is computing. */
function LoadedCuesView({
  bookId,
  alignmentStatus,
  audioPosition,
  canSeek,
  onCuesRowClick,
}: {
  bookId: string;
  alignmentStatus: PlayerSync["status"];
  audioPosition: number | null;
  canSeek: boolean;
  onCuesRowClick: (startSec: number) => void;
}) {
  const state = useTranscriptLoad(bookId);
  if (state.status === "ready") {
    return (
      <CuesView
        cues={state.cues}
        audioPosition={audioPosition}
        canSeek={canSeek}
        onCuesRowClick={onCuesRowClick}
      />
    );
  }
  const message =
    state.status === "loading"
      ? "Loading transcript…"
      : state.status === "error"
        ? "Transcript failed to load"
        : "No transcript available";
  return (
    <Message pulse={state.status === "loading"}>
      {message}
      {alignmentStatus === "loading" && (
        <span className="mt-1 block text-slate-600">
          Computing alignment… (first run can take a while)
        </span>
      )}
    </Message>
  );
}

function Message({ children, pulse }: { children: ReactNode; pulse: boolean }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
      <p
        className={`text-center text-xs text-slate-500 ${pulse ? "animate-pulse" : ""}`}
      >
        {children}
      </p>
    </div>
  );
}

function CuesView({
  cues,
  audioPosition,
  canSeek,
  onCuesRowClick,
}: {
  cues: Array<Cue>;
  audioPosition: number | null;
  canSeek: boolean;
  onCuesRowClick: (startSec: number) => void;
}) {
  const rows = useMemo(() => buildCuesRows(cues), [cues]);
  // Rows are interactive only when the player rules give a cues view click
  // something to do (follow mode: nothing).
  const clickable = !resolveGesture({
    gesture: "row-click",
    mode: playerModeFor(canSeek),
    view: "cues",
    wordMatched: false,
  }).every((effect) => effect.kind === "nothing");
  const activeCue = useMemo(
    () => (audioPosition === null ? -1 : activeCueIndex(cues, audioPosition)),
    [cues, audioPosition],
  );
  // Cue rows are one per cue, so the anchor cue index is its row index.
  const anchorCue = useMemo(
    () => anchorCueIndex(cues, activeCue, audioPosition),
    [cues, audioPosition, activeCue],
  );
  return (
    <VirtualRows
      rows={rows}
      anchorRow={anchorCue}
      renderRow={(row) =>
        row.kind === "cue" ? (
          <CuesViewRow
            cue={cues[row.cueIndex]}
            isActive={row.cueIndex === activeCue}
            title={canSeek ? "Play from this cue" : undefined}
            onClick={clickable ? onCuesRowClick : undefined}
          />
        ) : null
      }
    />
  );
}

function AlignmentView({
  prepared,
  cues,
  audioPosition,
  activeTokenSeq,
  activeCueIndex: activeCue,
  canSeek,
  onCueClick,
  onWordClick,
}: {
  prepared: PreparedAlignment;
  cues: Array<Cue>;
  audioPosition: number | null;
  activeTokenSeq: number;
  activeCueIndex: number;
  canSeek: boolean;
  onCueClick: (cueIndex: number) => void;
  onWordClick: (tokenSeq: number) => void;
}) {
  const rows = useMemo(() => buildAlignmentRows(prepared), [prepared]);
  // Rows and words are interactive only when the player rules give a click
  // something to do (follow mode: nothing).
  const clickable = !resolveGesture({
    gesture: "word-click",
    mode: playerModeFor(canSeek),
    view: "alignment",
    wordMatched: true,
  }).every((effect) => effect.kind === "nothing");
  const anchorRow = useMemo(
    () => anchorRowIndex(rows, anchorCueIndex(cues, activeCue, audioPosition)),
    [rows, cues, activeCue, audioPosition],
  );
  return (
    <VirtualRows
      rows={rows}
      anchorRow={anchorRow}
      renderRow={(row) =>
        row.kind === "gap" ? (
          <GapMarker tokens={row.tokens} />
        ) : (
          <CueRow
            prepared={prepared}
            cueIndex={row.cueIndex}
            isActive={row.cueIndex === activeCue}
            activeTokenSeq={activeTokenSeq}
            canSeek={canSeek}
            onCueClick={clickable ? onCueClick : undefined}
            onWordClick={clickable ? onWordClick : undefined}
          />
        )
      }
    />
  );
}

/**
 * The virtualized list both views share. `anchorRow` is the index of the row
 * to keep in view: the active cue, or between cues the last one started (-1:
 * none). The anchor row is centered on mount (a view switch mounts a fresh
 * list) and whenever it changes, instantly. The list scrolls only then, so
 * while paused the listener can scroll freely.
 * The list library clamps at the start and end, so the first and last cues sit
 * as close to the middle as the list allows.
 */
function VirtualRows({
  rows,
  anchorRow,
  renderRow,
}: {
  rows: Array<AlignmentRow>;
  anchorRow: number;
  renderRow: (row: AlignmentRow) => ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => 26,
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: 8,
  });

  useEffect(() => {
    if (anchorRow < 0) return;
    rowVirtualizer.scrollToIndex(anchorRow, { align: "center" });
  }, [anchorRow, rowVirtualizer]);

  return (
    <div ref={scrollerRef} className="min-h-0 flex-1 overflow-y-auto">
      <div
        className="relative w-full"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;
          return (
            <div
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              data-index={virtualRow.index}
              className="absolute left-0 top-0 w-full px-3 py-0.5"
              style={{
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {renderRow(row)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A cues view row: time column + the cue text as the VTT has it. */
function CuesViewRow({
  cue,
  isActive,
  title,
  onClick,
}: {
  cue: Cue | undefined;
  isActive: boolean;
  title: string | undefined;
  /** Absent: a click does nothing, so the row is static text, not a button. */
  onClick: ((startSec: number) => void) | undefined;
}) {
  if (!cue) return null;
  const content = (
    <>
      <span className="mr-1.5 text-[10px] tabular-nums text-cue-time">
        {formatDuration(cue.startSec)}
      </span>
      <span className={isActive ? "text-cue-active-text" : "text-cue-text"}>
        {cue.text}
      </span>
    </>
  );
  if (!onClick) {
    return (
      <div
        className={`block w-full rounded px-2 py-0.5 text-left text-xs ${
          isActive ? "bg-cue-active-bg" : ""
        }`}
      >
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onClick(cue.startSec)}
      title={title}
      className={`block w-full rounded px-2 py-0.5 text-left text-xs transition-colors ${
        isActive ? "bg-cue-active-bg" : "hover:bg-row-hover-bg"
      }`}
    >
      {content}
    </button>
  );
}

function CueRow({
  prepared,
  cueIndex,
  isActive,
  activeTokenSeq,
  canSeek,
  onCueClick,
  onWordClick,
}: {
  prepared: PreparedAlignment;
  cueIndex: number;
  isActive: boolean;
  activeTokenSeq: number;
  canSeek: boolean;
  /** Absent: clicks do nothing, so the row and its words are static text. */
  onCueClick: ((cueIndex: number) => void) | undefined;
  onWordClick: ((tokenSeq: number) => void) | undefined;
}) {
  const startSec = prepared.artifact.vtt.cues.startSec[cueIndex] ?? 0;
  const segments = useMemo(
    () => buildCueSegments(prepared, cueIndex),
    [prepared, cueIndex],
  );
  const hasTokens = (prepared.cueTokenCount[cueIndex] ?? 0) > 0;

  const content = (
    <>
      <span className="mr-1.5 text-[10px] tabular-nums text-cue-time">
        {formatDuration(startSec)}
      </span>
      {segments.map((segment) => {
        if (segment.tokenSeq === null) {
          if (!hasTokens) {
            return (
              <span key={segment.key} className="text-word-unmatched">
                {segment.text}
              </span>
            );
          }
          return <span key={segment.key}>{segment.text}</span>;
        }
        const seq = segment.tokenSeq;
        const matched = (prepared.epubSeq[seq] ?? -1) >= 0;
        const isActiveToken = isActive && seq === activeTokenSeq;
        const colour = isActiveToken
          ? "rounded-sm bg-word-active-bg text-word-active-text"
          : matched
            ? isActive
              ? "text-cue-active-text"
              : "text-cue-text"
            : "text-word-unmatched";
        if (!onWordClick) {
          return (
            <span key={segment.key} className={colour}>
              {segment.text}
            </span>
          );
        }
        return (
          // One gesture per word (symmetric with the reader's dblclick
          // reverse-sync); what it does per player mode is decided by the
          // player rules, not here. The enclosing row
          // is already a <button> (cue-start seek), so these stay <span>s
          // with onClick+stopPropagation — nesting buttons would be invalid
          // interactive semantics.
          <span
            key={segment.key}
            className={`cursor-pointer ${colour}`}
            onClick={(event) => {
              event.stopPropagation();
              onWordClick(seq);
            }}
            title={
              canSeek
                ? `Play from this word${matched ? " (shows in book)" : ""}`
                : matched
                  ? "Show in book"
                  : undefined
            }
          >
            {segment.text}
          </span>
        );
      })}
    </>
  );
  if (!onCueClick) {
    return (
      <div
        className={`block w-full rounded px-2 py-0.5 text-left text-xs ${
          isActive ? "bg-cue-active-bg" : ""
        }`}
      >
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onCueClick(cueIndex)}
      className={`block w-full rounded px-2 py-0.5 text-left text-xs transition-colors ${
        isActive ? "bg-cue-active-bg" : "hover:bg-row-hover-bg"
      }`}
    >
      {content}
    </button>
  );
}

/** Book content the narration never reads (a residual gap's EPUB side). */
function GapMarker({ tokens }: { tokens: number }) {
  return (
    <p className="px-2 py-0.5 text-[10px] italic text-gap-note">
      ~{tokens} words not narrated
    </p>
  );
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
