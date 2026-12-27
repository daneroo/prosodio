import type { SpanEvidence, WordRanges } from "./contracts.ts";
import { longestIncreasingSubsequence } from "./lis.ts";

/**
 * Exact matching within one region of both texts: phrases that occur exactly
 * once on each side of it, the largest set of them that keeps the order of
 * both texts, joined where they continue each other, then extended word by
 * word while both sides agree. Only words inside the region are read.
 */

/** A span before the matcher puts its step on it. */
export type RegionSpan = WordRanges & SpanEvidence;

interface Candidate {
  vttOffset: number;
  epubOffset: number;
}

export function matchRegion(
  vttNorms: readonly string[],
  epubNorms: readonly string[],
  phraseLength: number,
  region: WordRanges,
): RegionSpan[] {
  const candidates = sharedUniquePhrases(
    vttNorms,
    epubNorms,
    phraseLength,
    region,
  );
  const selected = selectMonotonic(candidates);
  const spans = trimOverlaps(coalesceDiagonalRuns(selected, phraseLength));
  extendSpans(spans, vttNorms, epubNorms, region);
  return spans;
}

/** Phrases unique on both sides of the region, in transcript order. */
function sharedUniquePhrases(
  vttNorms: readonly string[],
  epubNorms: readonly string[],
  phraseLength: number,
  region: WordRanges,
): Candidate[] {
  const vttUnique = uniquePhrases(
    vttNorms,
    phraseLength,
    region.vttStart,
    region.vttEnd,
  );
  const epubUnique = uniquePhrases(
    epubNorms,
    phraseLength,
    region.epubStart,
    region.epubEnd,
  );
  const candidates: Candidate[] = [];
  for (const [key, vttOffset] of vttUnique) {
    const epubOffset = epubUnique.get(key);
    if (epubOffset !== undefined) candidates.push({ vttOffset, epubOffset });
  }
  return candidates.sort((a, b) => a.vttOffset - b.vttOffset);
}

/**
 * Offsets of phrases occurring exactly once in [start, end), keyed by their
 * joined words. Normalized words contain no spaces, so equal keys are equal
 * phrases.
 */
function uniquePhrases(
  norms: readonly string[],
  phraseLength: number,
  start: number,
  end: number,
): Map<string, number> {
  const seen = new Map<string, number | null>(); // null = duplicate
  for (let i = start; i + phraseLength <= end; i++) {
    const key = norms.slice(i, i + phraseLength).join(" ");
    seen.set(key, seen.has(key) ? null : i);
  }
  const unique = new Map<string, number>();
  for (const [key, offset] of seen) {
    if (offset !== null) unique.set(key, offset);
  }
  return unique;
}

/** Maximum-cardinality monotonic chain: strictly increasing epubOffset. */
function selectMonotonic(candidates: Candidate[]): Candidate[] {
  const indices = longestIncreasingSubsequence(
    candidates.map((c) => c.epubOffset),
  );
  return indices.map((i) => candidates[i]!);
}

/**
 * Merge overlapping or adjacent candidates on the same VTT/EPUB diagonal into
 * exact spans; a diagonal break starts a new span.
 */
function coalesceDiagonalRuns(
  candidates: Candidate[],
  phraseLength: number,
): RegionSpan[] {
  const spans: RegionSpan[] = [];
  for (const candidate of candidates) {
    const last = spans.at(-1);
    const sameDiagonal =
      last &&
      candidate.vttOffset - candidate.epubOffset ===
        last.vttStart - last.epubStart;
    if (sameDiagonal && candidate.vttOffset <= last.vttEnd) {
      last.vttEnd = Math.max(last.vttEnd, candidate.vttOffset + phraseLength);
      last.epubEnd = Math.max(
        last.epubEnd,
        candidate.epubOffset + phraseLength,
      );
      last.phrases += 1;
    } else {
      spans.push({
        vttStart: candidate.vttOffset,
        vttEnd: candidate.vttOffset + phraseLength,
        epubStart: candidate.epubOffset,
        epubEnd: candidate.epubOffset + phraseLength,
        phrases: 1,
        extendedLeft: 0,
        extendedRight: 0,
      });
    }
  }
  return spans;
}

/**
 * LIS guarantees strictly increasing offsets, but consecutive spans on
 * different diagonals can still overlap, by up to one word less than a phrase
 * (a candidate may start that soon after its predecessor). Trim the later
 * span's start equally on both axes — it stays exact on its diagonal — and
 * drop spans a trim fully absorbs, so the result is ordered and
 * non-overlapping.
 */
function trimOverlaps(spans: RegionSpan[]): RegionSpan[] {
  const result: RegionSpan[] = [];
  for (const span of spans) {
    const prev = result.at(-1);
    if (prev) {
      const overlap = Math.max(
        prev.vttEnd - span.vttStart,
        prev.epubEnd - span.epubStart,
        0,
      );
      if (overlap > 0) {
        span.vttStart += overlap;
        span.epubStart += overlap;
        if (span.vttStart >= span.vttEnd || span.epubStart >= span.epubEnd) {
          continue;
        }
      }
    }
    result.push(span);
  }
  return result;
}

/**
 * Extend each span outward while normalized tokens match exactly, bounded by
 * the region and by neighboring spans on both axes; merge neighbors whose
 * extensions meet with no mismatch (same diagonal, touching on both axes).
 */
function extendSpans(
  spans: RegionSpan[],
  vttNorms: readonly string[],
  epubNorms: readonly string[],
  region: WordRanges,
): void {
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]!;
    const prev = spans[i - 1];
    const next = spans[i + 1];
    const vttLow = prev ? prev.vttEnd : region.vttStart;
    const epubLow = prev ? prev.epubEnd : region.epubStart;
    const vttHigh = next ? next.vttStart : region.vttEnd;
    const epubHigh = next ? next.epubStart : region.epubEnd;
    while (
      span.vttStart > vttLow &&
      span.epubStart > epubLow &&
      vttNorms[span.vttStart - 1] === epubNorms[span.epubStart - 1]
    ) {
      span.vttStart--;
      span.epubStart--;
      span.extendedLeft++;
    }
    while (
      span.vttEnd < vttHigh &&
      span.epubEnd < epubHigh &&
      vttNorms[span.vttEnd] === epubNorms[span.epubEnd]
    ) {
      span.vttEnd++;
      span.epubEnd++;
      span.extendedRight++;
    }
    // Merge with the previous span when the gap closed on both axes with no
    // mismatch — only possible on the same diagonal.
    if (
      prev &&
      span.vttStart === prev.vttEnd &&
      span.epubStart === prev.epubEnd
    ) {
      prev.vttEnd = span.vttEnd;
      prev.epubEnd = span.epubEnd;
      prev.phrases += span.phrases;
      prev.extendedRight += span.extendedLeft + span.extendedRight;
      spans.splice(i, 1);
      i--;
    }
  }
}
