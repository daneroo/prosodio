/**
 * Matching contracts. The matcher sees only normalized tokens and opaque
 * sequence offsets; no VTT cue, DOM, or CFI knowledge enters here. All ranges
 * are half-open token offsets into the flat VTT and EPUB sequences.
 */

/**
 * One matching step: how many words a phrase has, and the largest gap the step
 * runs in, counted on the gap's longer side (no limit: every gap). A phrase
 * must be unique, on both sides, within the gap the step is working in; for
 * the first step that gap is the whole book.
 */
export interface MatchingStep {
  phraseLength: number;
  gapLimit?: number;
}

/** What one step of a run did, with the settings it was run with. */
export interface StepRecord extends MatchingStep {
  /** Position in the list the matcher was given, from 1. */
  step: number;
  spans: number;
  wordsGained: number;
  /** Share of all transcript words matched once this step is done. */
  vttCoverage: number;
}

/** A half-open range of words in each text. */
export interface WordRanges {
  vttStart: number;
  vttEnd: number;
  epubStart: number;
  epubEnd: number;
}

/** Equally long on both sides: every span is an exact match. */
export interface MatchedSpan extends WordRanges {
  /** The step that found it: `StepRecord.step`. */
  step: number;
}

/** An unresolved region between neighboring accepted spans (or stream ends). */
export type ResidualGap = WordRanges;
