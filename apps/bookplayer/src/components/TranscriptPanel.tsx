/**
 * Transcript panel: lists the cues beside the ebook panel and follows the
 * audio position. Its two views are the same rows (lib/transcript-rows.ts);
 * the alignment view adds how each cue's words matched the ebook, the cues
 * view has the cues as the VTT has them. Which view shows, and what a click
 * does, are the player rules' business (lib/player-rules.ts, carried out by
 * PlayerView). A pure subscriber: PlayerView's usePlayerSync hook owns the
 * artifact fetch/prepare and the active-token/cue derivation.
 */
import { Fragment, useEffect, useMemo, useRef } from "react";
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
  buildRows,
  cuesFromArtifact,
  rowParts,
} from "#/lib/transcript-rows";
import type { Cue, TranscriptRow } from "#/lib/transcript-rows";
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
  /** Whether clicks can move the audio (local mode). What a click does is
   * decided by the player rules. */
  canSeek: boolean;
  onCueClick: (startSec: number) => void;
  onWordClick: (tokenSeq: number) => void;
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
  locateFailure,
}: TranscriptPanelProps) {
  // The artifact's cues when ready; otherwise the cues view loads its own.
  const artifactCues = useMemo(
    () => (prepared ? cuesFromArtifact(prepared) : null),
    [prepared],
  );
  const aligned = view === "alignment" ? prepared : null;
  const shownView = aligned ? "alignment" : "cues";
  const listProps = { audioPosition, canSeek, onCueClick };

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-page"
      data-testid="transcript-panel"
    >
      <Header
        view={shownView}
        showToggle={showToggle}
        onToggleView={onToggleView}
        prepared={aligned}
        locateFailure={locateFailure}
      />
      {artifactCues ? (
        // A view switch mounts a fresh list, centered on the active cue.
        <CueList
          key={shownView}
          {...listProps}
          cues={artifactCues}
          alignment={
            aligned && {
              prepared: aligned,
              activeTokenSeq,
              activeCueIndex: alignedCueIndex,
              onWordClick,
            }
          }
        />
      ) : (
        <LoadedCueList
          {...listProps}
          bookId={bookId}
          alignmentStatus={status}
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
    <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 text-[11px] text-faint">
      {showToggle && (
        <button
          type="button"
          onClick={onToggleView}
          className="-my-1 -ml-1 p-1 text-quiet transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus"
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
              className="font-medium text-error"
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
            <span className="text-faint">interpolated</span>
          )}
        </>
      )}
    </div>
  );
}

interface CueListProps {
  cues: Array<Cue>;
  /** What the alignment view adds; null: the cues view. */
  alignment: {
    prepared: PreparedAlignment;
    activeTokenSeq: number;
    activeCueIndex: number;
    onWordClick: (tokenSeq: number) => void;
  } | null;
  audioPosition: number | null;
  canSeek: boolean;
  onCueClick: (startSec: number) => void;
}

/** Cues view for a book whose alignment isn't ready: loads the transcript
 * itself (server function), so it works with no EPUB and while the alignment
 * is computing. */
function LoadedCueList({
  bookId,
  alignmentStatus,
  ...listProps
}: Omit<CueListProps, "cues" | "alignment"> & {
  bookId: string;
  alignmentStatus: PlayerSync["status"];
}) {
  const state = useTranscriptLoad(bookId);
  if (state.status === "ready") {
    return <CueList {...listProps} cues={state.cues} alignment={null} />;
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
        <span className="mt-1 block text-faint">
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
        className={`text-center text-xs text-faint ${pulse ? "animate-pulse" : ""}`}
      >
        {children}
      </p>
    </div>
  );
}

function CueList({
  cues,
  alignment,
  audioPosition,
  canSeek,
  onCueClick,
}: CueListProps) {
  const prepared = alignment?.prepared ?? null;
  const rows = useMemo(() => buildRows(cues, prepared), [cues, prepared]);
  // Interactive only when the player rules give a click something to do
  // (follow mode: nothing). They treat rows and words alike in this.
  const clickable = !resolveGesture({
    gesture: "row-click",
    mode: playerModeFor(canSeek),
    view: alignment ? "alignment" : "cues",
    wordMatched: false,
  }).every((effect) => effect.kind === "nothing");
  const alignedCue = alignment?.activeCueIndex;
  const activeCue = useMemo(
    () =>
      alignedCue ??
      (audioPosition === null ? -1 : activeCueIndex(cues, audioPosition)),
    [alignedCue, cues, audioPosition],
  );
  const anchorRow = useMemo(
    () => anchorRowIndex(rows, anchorCueIndex(cues, activeCue, audioPosition)),
    [rows, cues, activeCue, audioPosition],
  );
  return (
    <VirtualRows
      rows={rows}
      anchorRow={anchorRow}
      renderRow={(row) => {
        const isActive = row.cueIndex === activeCue;
        return (
          <Row
            row={row}
            cues={cues}
            prepared={prepared}
            isActive={isActive}
            activeTokenSeq={isActive ? alignment?.activeTokenSeq : undefined}
            onCueClick={clickable ? onCueClick : undefined}
            onWordClick={clickable ? alignment?.onWordClick : undefined}
          />
        );
      }}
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
  rows: Array<TranscriptRow>;
  anchorRow: number;
  renderRow: (row: TranscriptRow) => ReactNode;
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

/** The one row of both views: the time column, then the text beside it. */
function Row({
  row,
  cues,
  prepared,
  isActive,
  activeTokenSeq,
  onCueClick,
  onWordClick,
}: {
  row: TranscriptRow;
  cues: Array<Cue>;
  prepared: PreparedAlignment | null;
  isActive: boolean;
  activeTokenSeq: number | undefined;
  /** Absent: a click does nothing, so the row or its words are static text. */
  onCueClick: ((startSec: number) => void) | undefined;
  onWordClick: ((tokenSeq: number) => void) | undefined;
}) {
  const parts = useMemo(
    () => rowParts(row, cues, prepared),
    [row, cues, prepared],
  );
  const cue = row.cueIndex === null ? undefined : cues[row.cueIndex];
  const className = `grid w-full grid-cols-[3rem_minmax(0,1fr)] items-baseline gap-x-2 rounded px-2 py-0.5 text-left text-xs text-quiet ${
    isActive ? "bg-cue-active" : ""
  }`;
  const content = (
    <>
      <span className="text-[10px] tabular-nums text-faint">
        {cue && formatDuration(cue.startSec)}
      </span>
      <span className="break-words">
        {parts.map(({ key, text, tokenSeq, mark }) => {
          if (mark === "gap") {
            return (
              <Fragment key={key}>
                {" "}
                <span
                  className="whitespace-nowrap text-[10px] text-gap-note"
                  title="In the ebook, not narrated"
                >
                  {text}
                </span>
              </Fragment>
            );
          }
          const colour =
            tokenSeq !== null && tokenSeq === activeTokenSeq
              ? "rounded-sm bg-word-highlight text-content"
              : mark === "unmatched"
                ? "rounded-sm bg-word-unmatched"
                : "";
          if (tokenSeq === null || !onWordClick) {
            return (
              <span key={key} className={colour}>
                {text}
              </span>
            );
          }
          return (
            // The enclosing row is already a <button>, so a word stays a
            // <span>: nesting buttons would be invalid interactive semantics.
            <span
              key={key}
              className={`cursor-pointer ${colour}`}
              onClick={(event) => {
                event.stopPropagation();
                onWordClick(tokenSeq);
              }}
              title={`Play from this word${mark === "unmatched" ? "" : " (shows in book)"}`}
            >
              {text}
            </span>
          );
        })}
      </span>
    </>
  );
  if (!cue || !onCueClick) return <div className={className}>{content}</div>;
  return (
    <button
      type="button"
      onClick={() => onCueClick(cue.startSec)}
      title="Play from this cue"
      className={`${className} transition-colors ${isActive ? "" : "hover:bg-raised"}`}
    >
      {content}
    </button>
  );
}

function percent(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}
