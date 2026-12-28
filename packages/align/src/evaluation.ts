import type {
  MatchedSpan,
  ResidualGap,
  StepRecord,
  WordRanges,
} from "./contracts.ts";
import { gapSeconds, type TimedTranscript } from "./cue-times.ts";
import { computeGaps } from "./reconcile.ts";
import type { BookCounts } from "./run-results.ts";

/**
 * What an alignment is worth, in numbers: counts per book, their totals, and
 * the change between two lists of matching steps. Pure: alignments in, numbers
 * out. The runner beside it (runner.ts) reads the books and starts the
 * processes.
 */

export type { BookCounts, RunResults } from "./run-results.ts";

/** The parts of a BookAlignment the counts need. */
export interface EvaluatedAlignment {
  vtt: TimedTranscript & { provenance?: { model: string } };
  epub: { tokens: { length: number } };
  spans: readonly MatchedSpan[];
  gaps: readonly ResidualGap[];
  steps: readonly Pick<StepRecord, "step" | "wordsGained">[];
}

// COUNTS OF ONE BOOK

export function countBook(alignment: EvaluatedAlignment): BookCounts {
  const { vtt, spans, gaps, steps } = alignment;
  const bounds = {
    vttLength: vtt.words.length,
    epubLength: alignment.epub.tokens.length,
  };
  return {
    words: vtt.words.length,
    english: isEnglish(vtt.provenance),
    // A step only adds spans, so the gaps a step left are those between the
    // spans found up to it.
    steps: steps.map(({ step, wordsGained }) => ({
      wordsGained,
      unmatchedByGapSize: unmatchedByGapSize(
        computeGaps(
          spans.filter((span) => span.step <= step),
          bounds,
        ),
      ),
    })),
    secondsInLongGaps: secondsInLongGaps(gaps, vtt),
  };
}

/** English means transcribed with an English-only model, whose name says so. */
export function isEnglish(provenance?: { model: string }): boolean {
  return provenance?.model.endsWith(".en") ?? false;
}

// GAP MEASURES

/**
 * Sizes of gaps in words, limits included. The histogram's bars go by the
 * transcript words, the chance rate's rows by the longer side.
 */
export const gapSizes = [
  { label: "1", upTo: 1 },
  { label: "2", upTo: 2 },
  { label: "3–5", upTo: 5 },
  { label: "6–10", upTo: 10 },
  { label: "11–20", upTo: 20 },
  { label: "21–60", upTo: 60 },
  { label: "over 60", upTo: Infinity },
] as const;

/** Which of `gapSizes` this many words belong to. */
export function gapSizeIndex(words: number): number {
  return gapSizes.findIndex((size) => words <= size.upTo);
}

/** Transcript words in gaps, one number per entry of `gapSizes`. */
export function unmatchedByGapSize(gaps: readonly WordRanges[]): number[] {
  const bars = gapSizes.map(() => 0);
  for (const gap of gaps) {
    const words = gap.vttEnd - gap.vttStart;
    bars[gapSizeIndex(words)]! += words;
  }
  return bars;
}

/** A gap is long when it lasts more than this. */
export const longGapSeconds = 5;

export function secondsInLongGaps(
  gaps: readonly WordRanges[],
  transcript: TimedTranscript,
): number {
  return sum(gaps.map((gap) => gapSeconds(gap, transcript)).filter(isLong));
}

/**
 * Times are sums of fractions, so exactly five seconds can come out a hair
 * over, and not the same in a full run as from the browser's rounded cues.
 * Far above that noise, far below any real difference between word times.
 */
const timeNoiseSeconds = 1e-9;

function isLong(seconds: number): boolean {
  return seconds - longGapSeconds > timeNoiseSeconds;
}

/** Which bar of audio this moment belongs to, from 0. */
export function audioBarAt(timeSec: number, secondsPerBar: number): number {
  return Math.floor(timeSec / secondsPerBar);
}

/** The transcript words heard during one stretch of audio. */
export interface AudioBar {
  words: number;
  /** One number per step. */
  foundByStep: number[];
  /** Still not matched after the last step. */
  unmatched: number;
}

/**
 * The audio in stretches of equal length, up to the end of the transcript. Each
 * word counts at its own time, so a span or a gap can be in several.
 */
export function wordsOverTime(
  { vtt, spans, steps }: Pick<EvaluatedAlignment, "vtt" | "spans" | "steps">,
  secondsPerBar: number,
): AudioBar[] {
  // The latest of all, not the last: cues can overlap.
  let length = 0;
  for (const { endSec } of vtt.cues) {
    length = Math.max(length, Math.ceil(endSec / secondsPerBar));
  }
  for (const { timeSec } of vtt.words) {
    length = Math.max(length, audioBarAt(timeSec, secondsPerBar) + 1);
  }
  const bars = Array.from({ length }, (): AudioBar => ({
    words: 0,
    foundByStep: steps.map(() => 0),
    unmatched: 0,
  }));
  const stepOf = new Array<number>(vtt.words.length).fill(-1);
  for (const { step, vttStart, vttEnd } of spans) {
    stepOf.fill(
      steps.findIndex((record) => record.step === step),
      vttStart,
      vttEnd,
    );
  }
  vtt.words.forEach(({ timeSec }, word) => {
    const bar = bars[audioBarAt(timeSec, secondsPerBar)]!;
    const step = stepOf[word]!;
    bar.words += 1;
    if (step < 0) bar.unmatched += 1;
    else bar.foundByStep[step]! += 1;
  });
  return bars;
}

// TOTALS

/** The same counts for several books together. */
export type BookTotals = Omit<BookCounts, "english"> & { books: number };

/** Books of one run: all aligned with the same steps. */
export function sumBooks(books: readonly BookCounts[]): BookTotals {
  const steps = books[0]?.steps ?? [];
  return {
    books: books.length,
    words: sum(books.map((book) => book.words)),
    steps: steps.map((_, step) => ({
      wordsGained: sum(books.map((book) => book.steps[step]!.wordsGained)),
      unmatchedByGapSize: gapSizes.map((_, size) =>
        sum(books.map((book) => book.steps[step]!.unmatchedByGapSize[size]!)),
      ),
    })),
    secondsInLongGaps: sum(books.map((book) => book.secondsInLongGaps)),
  };
}

/** What VTT coverage is computed from. */
export type Counts = Pick<BookCounts, "words" | "steps">;

export function matchedWords({ steps }: Pick<Counts, "steps">): number {
  return sum(steps.map((step) => step.wordsGained));
}

/** Total matched words over total words. */
export function vttCoverage(counts: Counts): number {
  return counts.words > 0 ? matchedWords(counts) / counts.words : 0;
}

/** Bars of the books histogram: whole percents, open at both ends. */
const lowestPercent = 85;
const highestPercent = 96;
export const vttCoverageBars: readonly string[] = [
  `<${lowestPercent}%`,
  ...Array.from(
    { length: highestPercent - lowestPercent },
    (_, i) => `${lowestPercent + i}%`,
  ),
  `${highestPercent}%+`,
];

/** Books per entry of `vttCoverageBars`, once this many steps are done. */
export function booksByVttCoverage(
  books: readonly Counts[],
  stepsDone: number,
): number[] {
  const bars = vttCoverageBars.map(() => 0);
  for (const { words, steps } of books) {
    const matched = matchedWords({ steps: steps.slice(0, stepsDone) });
    // Multiplied first: dividing first can put 87% just under its bar.
    const percent = words > 0 ? Math.floor((matched * 100) / words) : 0;
    const bar = Math.min(percent, highestPercent) - lowestPercent + 1;
    bars[Math.max(0, bar)]! += 1;
  }
  return bars;
}

// COMPARING TWO LISTS OF STEPS

/** One book aligned with two lists of steps. */
export interface BookChange {
  before: BookCounts;
  after: BookCounts;
  /** Transcript words matched before, and no longer. */
  pairsLost: number;
  /** Transcript words matched before, now to another ebook word. */
  pairsMoved: number;
}

/** Earlier word pairs that aren't the same any more. */
export function pairsChanged({
  pairsLost,
  pairsMoved,
}: Pick<BookChange, "pairsLost" | "pairsMoved">): number {
  return pairsLost + pairsMoved;
}

/** Both alignments must come from the same transcript and EPUB. */
export function compareAlignments(
  before: EvaluatedAlignment,
  after: EvaluatedAlignment,
): BookChange {
  const now = wordPairs(after.spans);
  let pairsLost = 0;
  let pairsMoved = 0;
  for (const [vttWord, epubWord] of wordPairs(before.spans)) {
    const epubWordNow = now.get(vttWord);
    if (epubWordNow === undefined) pairsLost += 1;
    else if (epubWordNow !== epubWord) pairsMoved += 1;
  }
  return {
    before: countBook(before),
    after: countBook(after),
    pairsLost,
    pairsMoved,
  };
}

/** The ebook word of every matched transcript word. */
function wordPairs(spans: readonly MatchedSpan[]): Map<number, number> {
  const pairs = new Map<number, number>();
  for (const { vttStart, vttEnd, epubStart } of spans) {
    for (let word = vttStart; word < vttEnd; word++) {
      pairs.set(word, epubStart + (word - vttStart));
    }
  }
  return pairs;
}

export interface ChangeTotals<Book extends BookChange> {
  before: BookTotals;
  after: BookTotals;
  /** Books whose VTT coverage rose, and fell. */
  up: number;
  down: number;
  /** The book with the lowest change in VTT coverage. */
  worst: Book | undefined;
  pairsLost: number;
  pairsMoved: number;
}

export function sumChanges<Book extends BookChange>(
  books: readonly Book[],
): ChangeTotals<Book> {
  return {
    before: sumBooks(books.map((book) => book.before)),
    after: sumBooks(books.map((book) => book.after)),
    up: books.filter((book) => vttCoverageChange(book) > 0).length,
    down: books.filter((book) => vttCoverageChange(book) < 0).length,
    worst: [...books].sort(
      (a, b) => vttCoverageChange(a) - vttCoverageChange(b),
    )[0],
    pairsLost: sum(books.map((book) => book.pairsLost)),
    pairsMoved: sum(books.map((book) => book.pairsMoved)),
  };
}

/** Change in VTT coverage; below zero, the book loses. */
export function vttCoverageChange({
  before,
  after,
}: Pick<BookChange, "before" | "after">): number {
  return vttCoverage(after) - vttCoverage(before);
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
