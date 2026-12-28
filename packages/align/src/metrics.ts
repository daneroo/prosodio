import type { MatchedSpan, ResidualGap } from "./contracts.ts";
import type { EpubExtraction } from "./epub-extract.ts";
import type { VttSequence } from "./vtt-sequence.ts";

/**
 * The numbers an alignment carries for the player and the lab: VTT
 * coverage, ebook coverage, and one record per ebook section. The ebook coverage
 * counts every section, the ones without any match too.
 */

export interface MetricsThresholds {
  lowMatchRatio: number;
}

export interface SpineStats {
  spineIndex: number;
  spineHref: string;
  included: boolean;
  tokens: number;
  matchedTokens: number;
  matchRatio: number;
  anchorSpans: number;
  zeroMatch: boolean;
  lowMatch: boolean;
}

export interface AlignmentMetrics {
  vttTokens: number;
  epubTokens: number;
  vttMatchedTokens: number;
  epubMatchedTokens: number;
  /** Gross coverage — every extracted spine document included. */
  vttCoverage: number;
  epubCoverage: number;
  spanCount: number;
  gapCount: number;
  spines: SpineStats[];
}

export function computeMetrics(
  vtt: VttSequence,
  epub: EpubExtraction,
  spans: readonly MatchedSpan[],
  gaps: readonly ResidualGap[],
  thresholds: MetricsThresholds,
): AlignmentMetrics {
  const vttMatchedTokens = spans.reduce(
    (n, s) => n + (s.vttEnd - s.vttStart),
    0,
  );
  const epubMatchedTokens = spans.reduce(
    (n, s) => n + (s.epubEnd - s.epubStart),
    0,
  );

  return {
    vttTokens: vtt.words.length,
    epubTokens: epub.tokens.length,
    vttMatchedTokens,
    epubMatchedTokens,
    vttCoverage: ratio(vttMatchedTokens, vtt.words.length),
    epubCoverage: ratio(epubMatchedTokens, epub.tokens.length),
    spanCount: spans.length,
    gapCount: gaps.length,
    spines: computeSpineStats(epub, spans, thresholds),
  };
}

function computeSpineStats(
  epub: EpubExtraction,
  spans: readonly MatchedSpan[],
  thresholds: MetricsThresholds,
): SpineStats[] {
  const matchedBySpine = new Map<number, number>();
  const anchorsBySpine = new Map<number, Set<number>>();
  spans.forEach((span, spanIndex) => {
    for (let seq = span.epubStart; seq < span.epubEnd; seq++) {
      const spineIndex = epub.tokens[seq]!.spineIndex;
      matchedBySpine.set(spineIndex, (matchedBySpine.get(spineIndex) ?? 0) + 1);
      let set = anchorsBySpine.get(spineIndex);
      if (!set) anchorsBySpine.set(spineIndex, (set = new Set()));
      set.add(spanIndex);
    }
  });
  return epub.spineDocs.map((doc) => {
    const tokens = doc.included ? doc.normalized.tokens.length : 0;
    const matchedTokens = matchedBySpine.get(doc.spineIndex) ?? 0;
    const matchRatio = ratio(matchedTokens, tokens);
    return {
      spineIndex: doc.spineIndex,
      spineHref: doc.spineHref,
      included: doc.included,
      tokens,
      matchedTokens,
      matchRatio,
      anchorSpans: anchorsBySpine.get(doc.spineIndex)?.size ?? 0,
      zeroMatch: doc.included && tokens > 0 && matchedTokens === 0,
      lowMatch:
        doc.included && tokens > 0 && matchRatio < thresholds.lowMatchRatio,
    };
  });
}

function ratio(numerator: number, denominator: number): number {
  return denominator > 0 ? numerator / denominator : 0;
}
