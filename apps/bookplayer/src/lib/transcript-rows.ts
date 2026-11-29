/**
 * Pure row building for the transcript panel (TranscriptPanel): which rows
 * to list (alignment view: a leading gap, one cue row per cue, a gap row after
 * a cue whose gap skipped ebook tokens; cues view: one cue row per cue) and
 * how each cue's text is sliced into token segments and the text between
 * them. No React, no DOM, no epub.js: types
 * only from the alignment client.
 */
import type { PreparedAlignment } from "#/lib/alignment-client";
import { lastStartedIndex } from "./cues.ts";

export type AlignmentRow =
  | { kind: "gap"; key: string; tokens: number }
  | { kind: "cue"; key: string; cueIndex: number };

/** A cue as the cues view lists it, whichever source it came from (the
 * alignment artifact's columns or the transcript loader). */
export interface Cue {
  startSec: number;
  endSec: number;
  text: string;
}

/** One cue segment: either unstyled text between tokens (whitespace,
 * punctuation) or a token slice eligible for match/unmatched/active styling.
 * Slicing the raw cue text this way (instead of re-joining decoded tokens
 * with inserted spaces) keeps punctuation intact in the rendered line. */
export interface CueSegment {
  key: string;
  text: string;
  tokenSeq: number | null;
}

/** Rows for the whole alignment, in display order. */
export function buildAlignmentRows(
  prepared: PreparedAlignment,
): Array<AlignmentRow> {
  const cueCount = prepared.artifact.vtt.cues.startSec.length;
  const rows: Array<AlignmentRow> = [];
  if (prepared.leadingGapEpubTokens > 0) {
    rows.push({
      kind: "gap",
      key: "leading-gap",
      tokens: prepared.leadingGapEpubTokens,
    });
  }
  for (let cueIndex = 0; cueIndex < cueCount; cueIndex++) {
    const startSec = prepared.artifact.vtt.cues.startSec[cueIndex]!;
    rows.push({
      kind: "cue",
      key: `cue-${startSec}-${cueIndex}`,
      cueIndex,
    });
    const gapTokens = prepared.gapEpubTokens[cueIndex] ?? 0;
    if (gapTokens > 0) {
      rows.push({
        kind: "gap",
        key: `gap-${startSec}-${cueIndex}`,
        tokens: gapTokens,
      });
    }
  }
  return rows;
}

/** The artifact's cue columns as cue lines (cues view, alignment ready). */
export function cuesFromArtifact(prepared: PreparedAlignment): Array<Cue> {
  const { startSec, endSec, text } = prepared.artifact.vtt.cues;
  return startSec.map((start, index) => ({
    startSec: start,
    endSec: endSec[index] ?? start,
    text: text[index] ?? "",
  }));
}

/** Rows for the cues view: one cue row per cue, no alignment layer. Keys
 * and shape match the alignment view's cue rows, so both sources (and both
 * views) list the same cues the same way. */
export function buildCuesRows(
  cues: ReadonlyArray<{ startSec: number }>,
): Array<Extract<AlignmentRow, { kind: "cue" }>> {
  return cues.map((cue, cueIndex) => ({
    kind: "cue",
    key: `cue-${cue.startSec}-${cueIndex}`,
    cueIndex,
  }));
}

export function buildCueSegments(
  prepared: PreparedAlignment,
  cueIndex: number,
): Array<CueSegment> {
  const { artifact, cueTokenStart, cueTokenCount } = prepared;
  const { vtt } = artifact;
  const text = vtt.cues.text[cueIndex] ?? "";
  const tokenStart = cueTokenStart[cueIndex] ?? -1;
  const tokenCount = cueTokenCount[cueIndex] ?? 0;

  if (tokenCount <= 0 || tokenStart < 0) {
    return [{ key: "plain-0", text, tokenSeq: null }];
  }

  const segments: Array<CueSegment> = [];
  let cursor = 0;
  for (let k = 0; k < tokenCount; k++) {
    const seq = tokenStart + k;
    const charStart = vtt.tokens.charStart[seq] ?? cursor;
    const charEnd = vtt.tokens.charEnd[seq] ?? charStart;
    if (charStart > cursor) {
      segments.push({
        key: `gap-${seq}`,
        text: text.slice(cursor, charStart),
        tokenSeq: null,
      });
    }
    segments.push({
      key: `tok-${seq}`,
      text: text.slice(charStart, charEnd),
      tokenSeq: seq,
    });
    cursor = charEnd;
  }
  if (cursor < text.length) {
    segments.push({ key: "trail", text: text.slice(cursor), tokenSeq: null });
  }
  return segments;
}

/** The first VTT token of a cue that matched an ebook word, or null. */
export function firstMatchedToken(
  prepared: PreparedAlignment,
  cueIndex: number,
): number | null {
  const start = prepared.cueTokenStart[cueIndex] ?? -1;
  const count = prepared.cueTokenCount[cueIndex] ?? 0;
  if (start < 0) return null;
  for (let seq = start; seq < start + count; seq++) {
    if ((prepared.epubSeq[seq] ?? -1) >= 0) return seq;
  }
  return null;
}

/**
 * The cue to keep in view: the active cue, else (between words or cues, where
 * none is active) the last cue started, so a hand-over between views lands on
 * the cue being heard. -1: none (audio position unknown or before the first
 * cue).
 */
export function anchorCueIndex(
  cues: ReadonlyArray<{ startSec: number }>,
  activeCue: number,
  audioPosition: number | null,
): number {
  if (activeCue >= 0) return activeCue;
  return audioPosition === null ? -1 : lastStartedIndex(cues, audioPosition);
}

/** The index in `rows` of the row for `cueIndex`; -1 when there is none. */
export function anchorRowIndex(
  rows: ReadonlyArray<AlignmentRow>,
  cueIndex: number,
): number {
  if (cueIndex < 0) return -1;
  return rows.findIndex(
    (row) => row.kind === "cue" && row.cueIndex === cueIndex,
  );
}
