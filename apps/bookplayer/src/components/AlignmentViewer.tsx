/**
 * Alignment panel: the transcript cue list annotated with word-level
 * match/mismatch from the alignment engine (plan
 * thoughts/plans/bookplayer-align-refine-model.md, T4.2). Matches are
 * word-by-word — one cue can mix matched and unmatched tokens. During
 * playback the active cue and its active token are highlighted. Residual-gap
 * markers flag book content the narration never reads. Clicks are reported to the player view. A pure
 * subscriber (plan thoughts/plans/player-sync-core.md, S2): the player view's
 * usePlayerSync hook (lib/player-sync.ts) owns the artifact fetch/prepare and
 * the active-token/cue derivation, so the link works with this panel
 * closed; this component only builds rows and renders.
 */
import { useEffect, useMemo, useRef } from "react";

import { useVirtualizer } from "@tanstack/react-virtual";

import { formatDuration } from "#/lib/browse";
import type { PreparedAlignment } from "#/lib/alignment-client";
import type { PlayerSync } from "#/lib/player-sync";
import { buildAlignmentRows, buildCueSegments } from "#/lib/transcript-rows";
import type { LocateResult } from "#/components/EpubReader";

type LocateFailure = Extract<LocateResult, { ok: false }>;

interface AlignmentViewerProps {
  prepared: PreparedAlignment | null;
  status: PlayerSync["status"];
  activeTokenSeq: number;
  activeCueIndex: number;
  /** Whether clicks can move the audio (local mode); only affects the word
   * tooltip. What a click does is decided by the player view's gesture rules. */
  canSeek: boolean;
  onCueClick: (cueIndex: number) => void;
  onWordClick: (tokenSeq: number) => void;
  /** Last failed EPUB link/show-in-book attempt; rendered as a status hint. */
  locateFailure?: LocateFailure | null;
}

export function AlignmentViewer({
  prepared,
  status,
  activeTokenSeq,
  activeCueIndex,
  canSeek,
  onCueClick,
  onWordClick,
  locateFailure,
}: AlignmentViewerProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () => (status !== "ready" || !prepared ? [] : buildAlignmentRows(prepared)),
    [status, prepared],
  );

  const activeRowIndex = useMemo(
    () =>
      activeCueIndex < 0
        ? -1
        : rows.findIndex(
            (row) => row.kind === "cue" && row.cueIndex === activeCueIndex,
          ),
    [rows, activeCueIndex],
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => 26,
    getItemKey: (index) => rows[index]?.key ?? index,
    overscan: 8,
  });

  useEffect(() => {
    if (activeRowIndex < 0) return;
    rowVirtualizer.scrollToIndex(activeRowIndex, { align: "auto" });
  }, [activeRowIndex, rowVirtualizer]);

  if (status !== "ready" || !prepared) {
    const message =
      status === "loading"
        ? "Computing alignment… (first run can take a while)"
        : status === "error"
          ? "Alignment failed to load"
          : "No alignment for this book (needs both EPUB and transcript)";
    return (
      <div
        className="flex h-full items-center justify-center bg-slate-900/60 p-4"
        data-testid="alignment-viewer"
      >
        <p
          className={`text-center text-xs text-slate-500 ${status === "loading" ? "animate-pulse" : ""}`}
        >
          {message}
        </p>
      </div>
    );
  }

  const { metrics } = prepared.artifact.match;
  return (
    <div
      className="flex h-full min-h-0 flex-col bg-slate-900/60"
      data-testid="alignment-viewer"
    >
      <div className="shrink-0 border-b border-slate-700 px-3 py-1.5 text-[11px] text-slate-500">
        {locateFailure && (
          <span
            className="mr-2 font-medium text-locate-error"
            title={`EPUB location failed: ${locateFailure.reason}. Open the console for details.`}
          >
            ✕ location
          </span>
        )}
        <span className="tabular-nums">
          narration {percent(metrics.vttCoverage)} · book{" "}
          {percent(metrics.epubCoverage)} · {metrics.spanCount} spans ·{" "}
          {metrics.gapCount} gaps
        </span>
        {prepared.artifact.source.vttTiming === "interpolated" && (
          <span className="ml-2 text-slate-600">(interpolated times)</span>
        )}
      </div>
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
                {row.kind === "gap" ? (
                  <GapMarker tokens={row.tokens} />
                ) : (
                  <CueRow
                    prepared={prepared}
                    cueIndex={row.cueIndex}
                    isActive={row.cueIndex === activeCueIndex}
                    activeTokenSeq={activeTokenSeq}
                    canSeek={canSeek}
                    onCueClick={onCueClick}
                    onWordClick={onWordClick}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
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
  onCueClick: (cueIndex: number) => void;
  onWordClick: (tokenSeq: number) => void;
}) {
  const startSec = prepared.artifact.vtt.cues.startSec[cueIndex] ?? 0;
  const segments = useMemo(
    () => buildCueSegments(prepared, cueIndex),
    [prepared, cueIndex],
  );
  const hasTokens = (prepared.cueTokenCount[cueIndex] ?? 0) > 0;

  return (
    <button
      type="button"
      onClick={() => onCueClick(cueIndex)}
      className={`block w-full rounded px-2 py-0.5 text-left text-xs transition-colors ${
        isActive ? "bg-cue-active-bg" : "hover:bg-row-hover-bg"
      }`}
    >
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
        return (
          // One gesture per word (symmetric with the reader's dblclick
          // reverse-sync); what it does per player mode is decided by the
          // player rules, not here. The enclosing row
          // is already a <button> (cue-start seek), so these stay <span>s
          // with onClick+stopPropagation — nesting buttons would be invalid
          // interactive semantics.
          <span
            key={segment.key}
            className={`cursor-pointer ${
              isActiveToken
                ? "rounded-sm bg-word-active-bg text-word-active-text"
                : matched
                  ? isActive
                    ? "text-cue-active-text"
                    : "text-cue-text"
                  : "text-word-unmatched"
            }`}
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
