/**
 * Pure rows for the transcript panel (TranscriptPanel), the same for both
 * views: which rows to list (`buildRows`) and what each one says (`rowParts`:
 * words, marks and gap notes). The cues view is the alignment view without
 * the alignment, so it has no marks and no gap notes. No React, no DOM, no
 * epub.js: types only from the alignment client.
 */

import type { PreparedAlignment } from "#/lib/alignment-client";

import { lastStartedIndex } from "./cues.ts";

/** Skipped ebook words from which a gap note gets a row of its own; a shorter
 *  one ends its cue. About a sentence: some ten gaps per book are longer. */
export const LONG_GAP_WORDS = 20;

export interface TranscriptRow {
  key: string;
  /** null: the row is only a gap note. */
  cueIndex: number | null;
  /** Ebook words skipped here, for the gap note; 0: no note. */
  gapWords: number;
}

/** A run of a row's text. */
export interface RowPart {
  key: string;
  text: string;
  /** The VTT word it is; null for the text between words and for gap notes. */
  tokenSeq: number | null;
  mark: "unmatched" | "gap" | null;
  /** The step that matched the word; also on the text between two words of
   *  the same step, so that a phrase reads as one. */
  step: number | null;
}

/** A cue as the cues view lists it, whichever source it came from (the
 * alignment artifact's columns or the transcript loader). */
export interface Cue {
  startSec: number;
  endSec: number;
  text: string;
}

/** The rows in display order. `prepared` null: the cues view. */
export function buildRows(
  cues: ReadonlyArray<{ startSec: number }>,
  prepared: PreparedAlignment | null,
): Array<TranscriptRow> {
  const rows: Array<TranscriptRow> = [];
  const leading = prepared?.leadingGapEpubTokens ?? 0;
  if (leading > 0) {
    rows.push({ key: "leading-gap", cueIndex: null, gapWords: leading });
  }
  cues.forEach(({ startSec }, cueIndex) => {
    const gapWords = prepared?.gapEpubTokens[cueIndex] ?? 0;
    const long = gapWords >= LONG_GAP_WORDS;
    rows.push({
      key: `cue-${startSec}-${cueIndex}`,
      cueIndex,
      gapWords: long ? 0 : gapWords,
    });
    if (long) {
      rows.push({
        key: `gap-${startSec}-${cueIndex}`,
        cueIndex: null,
        gapWords,
      });
    }
  });
  return rows;
}

/** What a row says: its cue's text, then its gap note. */
export function rowParts(
  { cueIndex, gapWords }: TranscriptRow,
  cues: ReadonlyArray<{ text: string }>,
  prepared: PreparedAlignment | null,
): Array<RowPart> {
  const parts =
    cueIndex === null
      ? []
      : cueParts(cues[cueIndex]?.text ?? "", cueIndex, prepared);
  if (gapWords > 0) {
    parts.push({
      key: "gap",
      text: `~${gapWords} ${gapWords === 1 ? "word" : "words"}~`,
      tokenSeq: null,
      mark: "gap",
      step: null,
    });
  }
  return parts;
}

/** Slices the cue's own text, rather than joining its words with spaces, so
 *  the punctuation stays. */
function cueParts(
  text: string,
  cueIndex: number,
  prepared: PreparedAlignment | null,
): Array<RowPart> {
  if (!prepared)
    return [{ key: "cue", text, tokenSeq: null, mark: null, step: null }];
  const { charStart, charEnd } = prepared.artifact.vtt.tokens;
  const start = prepared.cueTokenStart[cueIndex] ?? -1;
  const count = prepared.cueTokenCount[cueIndex] ?? 0;
  // A cue without words (music notes) matched nothing.
  if (start < 0 || count <= 0) {
    return [
      { key: "cue", text, tokenSeq: null, mark: "unmatched", step: null },
    ];
  }

  const parts: Array<RowPart> = [];
  let cursor = 0;
  let lastStep: number | null = null;
  const pushTextUpTo = (end: number, key: string, nextStep: number | null) => {
    if (end <= cursor) return;
    parts.push({
      key,
      text: text.slice(cursor, end),
      tokenSeq: null,
      mark: null,
      step: nextStep === lastStep ? nextStep : null,
    });
  };
  for (let seq = start; seq < start + count; seq++) {
    const from = charStart[seq] ?? cursor;
    const to = charEnd[seq] ?? from;
    const matched = (prepared.epubSeq[seq] ?? -1) >= 0;
    const step = matched ? (prepared.tokenStep[seq] ?? null) : null;
    pushTextUpTo(from, `before-${seq}`, step);
    parts.push({
      key: `word-${seq}`,
      text: text.slice(from, to),
      tokenSeq: seq,
      mark: matched ? null : "unmatched",
      step,
    });
    cursor = to;
    lastStep = step;
  }
  pushTextUpTo(text.length, "trail", null);
  return parts;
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
  rows: ReadonlyArray<TranscriptRow>,
  cueIndex: number,
): number {
  if (cueIndex < 0) return -1;
  return rows.findIndex((row) => row.cueIndex === cueIndex);
}
