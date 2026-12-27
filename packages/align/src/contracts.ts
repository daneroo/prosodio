/**
 * Matching contracts. The matcher sees only normalized tokens and opaque
 * sequence offsets; no VTT cue, DOM, or CFI knowledge enters here. All ranges
 * are half-open token offsets into the flat VTT and EPUB sequences.
 */

/**
 * The canonical EPUB position: a half-open character range in one spine
 * document's normalized text stream. The extraction layer owns the mapping
 * back to raw text (and eventually a viewer range); the matcher treats this
 * value as opaque.
 */
export interface EpubTextAddress {
  spineIndex: number;
  spineHref: string;
  start: number;
  end: number;
}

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

/** Why a span is there; its step says what kind of phrase it started from. */
export interface SpanEvidence {
  /** Unique phrases this span joins. */
  phrases: number;
  /** Words gained by exact extension beyond those phrases. */
  extendedLeft: number;
  extendedRight: number;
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
  evidence: SpanEvidence;
}

/** An unresolved region between neighboring accepted spans (or stream ends). */
export type ResidualGap = WordRanges;
