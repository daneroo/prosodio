import type {
  MatchedSpan,
  MatchingStep,
  ResidualGap,
  WordRanges,
} from "./contracts.ts";
import {
  gapSizeIndex,
  gapSizes,
  sum,
  vttCoverage,
  type BookCounts,
} from "./evaluation.ts";
import { matchRegion } from "./match-region.ts";
import { longerSide, withinLimit } from "./matcher.ts";
import { computeGaps } from "./reconcile.ts";

/**
 * The chance rate of each matching step: how many words it matches when the
 * ebook text is deliberately the wrong one, against the right one. Pure:
 * words and spans in, numbers out.
 *
 * A step after the first is tried on the very gaps it received. Each gap gets
 * the ebook side of another gap of the same book with the same two widths.
 */

/** Words matched on gaps of one kind, with the right and the wrong text. */
export interface ChanceCounts {
  /** Gaps where a phrase fits on both sides; in smaller ones none can match. */
  gaps: number;
  /** Those with no other gap of the same widths. The words leave them out. */
  withoutPartner: number;
  /** Words matched with the gap's own ebook text. */
  realWords: number;
  /** Words matched on the same gaps with their partner's ebook text. */
  falseWords: number;
}

/**
 * With fewer gaps that have a partner, or books for step 1, a few words would
 * decide the rate.
 */
export const minimumPairs = 100;

/** False words per real word. Undefined where the counts can't tell. */
export function chanceRate(counts: ChanceCounts): number | undefined {
  const pairs = counts.gaps - counts.withoutPartner;
  if (pairs < minimumPairs || counts.realWords === 0) return undefined;
  return counts.falseWords / counts.realWords;
}

/** What one book adds: per step after the first, per entry of `gapSizes`. */
export type BookChance = ChanceCounts[][];

export interface BookWords {
  vttNorms: readonly string[];
  epubNorms: readonly string[];
}

/** `spans` are the book's own, found by exactly these steps. */
export function bookChance(
  { vttNorms, epubNorms }: BookWords,
  spans: readonly MatchedSpan[],
  steps: readonly MatchingStep[],
): BookChance {
  const bounds = { vttLength: vttNorms.length, epubLength: epubNorms.length };
  return steps.slice(1).map(({ phraseLength, gapLimit }, i) => {
    const step = i + 2;
    const received = computeGaps(
      spans.filter((span) => span.step < step),
      bounds,
    ).filter(
      (gap) =>
        withinLimit(gap, gapLimit) && Math.min(...widths(gap)) >= phraseLength,
    );
    const wordsIn = (region: WordRanges) =>
      matchRegion(vttNorms, epubNorms, phraseLength, region).reduce(
        (words, span) => words + (span.vttEnd - span.vttStart),
        0,
      );
    const bySize = gapSizes.map(noChance);
    for (const [gap, partner] of withPartners(received)) {
      const counts = bySize[gapSizeIndex(longerSide(gap))]!;
      counts.gaps += 1;
      if (!partner) {
        counts.withoutPartner += 1;
        continue;
      }
      const { epubStart, epubEnd } = partner;
      counts.realWords += wordsIn(gap);
      counts.falseWords += wordsIn({ ...gap, epubStart, epubEnd });
    }
    return bySize;
  });
}

function widths(gap: WordRanges): [vtt: number, epub: number] {
  return [gap.vttEnd - gap.vttStart, gap.epubEnd - gap.epubStart];
}

function withPartners(
  gaps: readonly ResidualGap[],
): [ResidualGap, ResidualGap | undefined][] {
  const sameWidths = new Map<string, ResidualGap[]>();
  for (const gap of gaps) {
    const key = widths(gap).join("x");
    const group = sameWidths.get(key);
    if (group) group.push(gap);
    else sameWidths.set(key, [gap]);
  }
  return [...sameWidths.values()].flatMap((group) =>
    group.map((gap, i): [ResidualGap, ResidualGap | undefined] => [
      gap,
      partnerOf(group, i),
    ]),
  );
}

/**
 * The one half the group further on, so far away in the book rather than next
 * door. Everyone gets another one, and is the partner of one.
 */
export function partnerOf<T>(group: readonly T[], i: number): T | undefined {
  if (group.length < 2) return undefined;
  return group[(i + Math.floor(group.length / 2)) % group.length];
}

// SEVERAL BOOKS

/** Below this VTT coverage, a book is probably paired with the wrong EPUB. */
export const minimumVttCoverage = 0.5;

/** One book aligned with its own EPUB, and tried with wrong text. */
export interface MeasuredBook {
  counts: BookCounts;
  laterSteps: BookChance;
}

export type MeasuredWithWrongBook = MeasuredBook & {
  /** Words step 1 matched with another book's EPUB, if there was one. */
  wrongBookWords?: number;
};

/**
 * Whose EPUB to give each book for step 1, which has no gaps to swap: the
 * position of another one, English too if the book is. Undefined for a book
 * that is left out or has no partner.
 */
export function wrongBooks(
  books: readonly { counts: BookCounts }[],
): (number | undefined)[] {
  const groupOf = (english: boolean) =>
    [...books.keys()].filter(
      (i) => isMeasured(books[i]!) && books[i]!.counts.english === english,
    );
  const groups = [groupOf(true), groupOf(false)];
  return books.map((_, i) => {
    const group = groups.find((positions) => positions.includes(i)) ?? [];
    return partnerOf(group, group.indexOf(i));
  });
}

function isMeasured({ counts }: { counts: BookCounts }): boolean {
  return vttCoverage(counts) >= minimumVttCoverage;
}

export interface StepChance {
  total: ChanceCounts;
  /** Per entry of `gapSizes`. Step 1 has none: its gap is the whole book. */
  bySize?: ChanceCounts[];
}

export interface ChanceTotals {
  books: number;
  /** Books under `minimumVttCoverage`, which count nowhere else. */
  leftOut: number;
  steps: StepChance[];
}

export function sumChance(
  books: readonly MeasuredWithWrongBook[],
): ChanceTotals {
  const measured = books.filter(isMeasured);
  const paired = measured.filter((book) => book.wrongBookWords !== undefined);
  const first: StepChance = {
    total: {
      gaps: measured.length,
      withoutPartner: measured.length - paired.length,
      realWords: sum(paired.map(({ counts }) => counts.steps[0]!.wordsGained)),
      falseWords: sum(paired.map((book) => book.wrongBookWords!)),
    },
  };
  const later = (measured[0]?.laterSteps ?? []).map((_, step): StepChance => {
    const bySize = gapSizes.map((_, size) =>
      sumCounts(measured.map((book) => book.laterSteps[step]![size]!)),
    );
    return { total: sumCounts(bySize), bySize };
  });
  return {
    books: measured.length,
    leftOut: books.length - measured.length,
    steps: [first, ...later],
  };
}

function sumCounts(counts: readonly ChanceCounts[]): ChanceCounts {
  return counts.reduce(
    (total, one) => ({
      gaps: total.gaps + one.gaps,
      withoutPartner: total.withoutPartner + one.withoutPartner,
      realWords: total.realWords + one.realWords,
      falseWords: total.falseWords + one.falseWords,
    }),
    noChance(),
  );
}

function noChance(): ChanceCounts {
  return { gaps: 0, withoutPartner: 0, realWords: 0, falseWords: 0 };
}
