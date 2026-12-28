import type {
  MatchedSpan,
  MatchingStep,
  ResidualGap,
  StepRecord,
} from "./contracts.ts";
import { matchRegion } from "./match-region.ts";
import { computeGaps, reconcile, type RejectedSpan } from "./reconcile.ts";

/**
 * The matcher: two lists of normalized words and an ordered list of matching
 * steps in; spans, gaps and one record per step out. Pure, and blind to where
 * the words come from.
 *
 * Every step works the same way: in each gap the earlier steps left, within
 * its limit, it adds the spans it finds there. Before the first step there is
 * one gap, the whole book.
 */

export interface MatchResult {
  spans: MatchedSpan[];
  gaps: ResidualGap[];
  steps: StepRecord[];
  /** Always empty unless the matcher has a bug: spans the gate refused. */
  rejected: RejectedSpan[];
}

export function matchWords(
  vttNorms: readonly string[],
  epubNorms: readonly string[],
  steps: readonly MatchingStep[],
): MatchResult {
  const bounds = { vttLength: vttNorms.length, epubLength: epubNorms.length };
  let spans: MatchedSpan[] = [];
  let gaps = computeGaps(spans, bounds);
  let matchedWords = 0;
  const records: StepRecord[] = [];
  const rejected: RejectedSpan[] = [];

  for (const [index, settings] of steps.entries()) {
    const step = index + 1;
    const found = gaps
      .filter((gap) => withinLimit(gap, settings.gapLimit))
      .flatMap((gap) =>
        matchRegion(vttNorms, epubNorms, settings.phraseLength, gap),
      )
      .map(
        ({ phrases, extendedLeft, extendedRight, ...range }): MatchedSpan => ({
          step,
          ...range,
          evidence: { phrases, extendedLeft, extendedRight },
        }),
      );
    const result = reconcile(spans, found, bounds);
    const matchedNow = countVttWords(result.accepted);
    records.push({
      step,
      phraseLength: settings.phraseLength,
      gapLimit: settings.gapLimit,
      spans: result.accepted.length - spans.length,
      wordsGained: matchedNow - matchedWords,
      vttCoverage: bounds.vttLength > 0 ? matchedNow / bounds.vttLength : 0,
    });
    rejected.push(...result.rejected);
    spans = result.accepted;
    matchedWords = matchedNow;
    gaps = computeGaps(spans, bounds);
  }

  return { spans, gaps, steps: records, rejected };
}

export function withinLimit(gap: ResidualGap, gapLimit = Infinity): boolean {
  return longerSide(gap) <= gapLimit;
}

/** A gap is as large as its longer side. */
export function longerSide(gap: ResidualGap): number {
  return Math.max(gap.vttEnd - gap.vttStart, gap.epubEnd - gap.epubStart);
}

function countVttWords(spans: readonly MatchedSpan[]): number {
  return spans.reduce((n, span) => n + (span.vttEnd - span.vttStart), 0);
}
