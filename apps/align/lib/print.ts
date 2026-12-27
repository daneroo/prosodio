import type { MatchingStep } from "@prosodio/align";
import {
  gapSizes,
  longGapSeconds,
  matchedWords,
  pairsChanged,
  sumBooks,
  sumChanges,
  vttCoverage,
  vttCoverageChange,
  type BookChange,
  type BookCounts,
  type BookTotals,
} from "@prosodio/align/evaluation";

/** What the CLI prints: numbers of @prosodio/align/evaluation, as lines. */

const noHeadline = "No English books, so no headline VTT coverage";

// COUNTS

/** One book as it finishes: coverage, what each step gave, time taken. */
export function bookLine(
  base: string,
  counts: BookCounts,
  seconds: number,
): string {
  const gains = counts.steps.map(({ wordsGained }, i) => {
    const points = counts.words > 0 ? wordsGained / counts.words : 0;
    return i === 0 ? percent(points) : signedPoints(points);
  });
  const language = counts.english ? "" : " (not English)";
  return (
    `${percent(vttCoverage(counts))} = ${gains.join(" ")}  ` +
    `${seconds.toFixed(1)}s  ${base}${language}`
  );
}

/**
 * The headline counts English books only; the line for all books follows it.
 */
export function totalsLines(
  books: readonly BookCounts[],
  steps: readonly MatchingStep[],
): string[] {
  const english = sumBooks(books.filter((book) => book.english));
  const all = sumBooks(books);
  return [
    ...(english.books > 0 ? headline(english, steps) : [noHeadline]),
    `All ${all.books} books, ${all.books - english.books} not English: ` +
      `VTT coverage ${percent(vttCoverage(all))}, ` +
      `${integer(matchedWords(all))} of ${integer(all.words)} words`,
  ];
}

function headline(
  totals: BookTotals,
  steps: readonly MatchingStep[],
): string[] {
  const unmatched = totals.steps.at(-1)?.unmatchedByGapSize ?? [];
  let matched = 0;
  return [
    `English books only (${totals.books}): ` +
      `VTT coverage ${percent(vttCoverage(totals))}, ` +
      `${integer(matchedWords(totals))} of ${integer(totals.words)} words`,
    ...totals.steps.map(({ wordsGained }, i) => {
      matched += wordsGained;
      return (
        `  step ${i + 1} (${describeStep(steps[i]!)}): ` +
        `+${integer(wordsGained)} words, ${percent(matched / totals.words)}`
      );
    }),
    `  not matched: ${integer(totals.words - matched)} words; by size of gap in words: ` +
      gapSizes
        .map(({ label }, i) => `${label}: ${integer(unmatched[i]!)}`)
        .join(", "),
    `  audio in gaps over ${longGapSeconds} s: ${duration(totals.secondsInLongGaps)}`,
  ];
}

function describeStep({ phraseLength, gapLimit }: MatchingStep): string {
  const words = `${phraseLength} ${phraseLength === 1 ? "word" : "words"}`;
  return gapLimit === undefined ? words : `${words}, gaps to ${gapLimit}`;
}

// COMPARISON

export type NamedChange = BookChange & { base: string };

/**
 * Every book that changed, the losing ones last and in red, then the totals.
 * `red` is the caller's, which knows whether the terminal has colors.
 */
export function comparisonLines(
  books: readonly NamedChange[],
  red: (text: string) => string,
): string[] {
  const all = sumChanges(books);
  const english = sumChanges(books.filter((book) => book.before.english));
  const same = books.length - all.up - all.down;
  return [
    ...books
      .filter((book) => vttCoverageChange(book) !== 0 || pairsChanged(book) > 0)
      .sort((a, b) => vttCoverageChange(b) - vttCoverageChange(a))
      .map((book) =>
        vttCoverageChange(book) < 0 ? red(changeLine(book)) : changeLine(book),
      ),
    english.before.books > 0
      ? totalChangeLine(`English books only (${english.before.books})`, english)
      : noHeadline,
    totalChangeLine(`All ${books.length} books`, all),
    `Books up: ${all.up}, down: ${all.down}, same VTT coverage: ${same}`,
    ...(all.worst && same < books.length
      ? [
          `Worst book: ${signedPoints(vttCoverageChange(all.worst))} points, ${all.worst.base}`,
        ]
      : []),
    `Earlier word pairs changed: ${integer(pairsChanged(all))} ` +
      `(${integer(all.pairsLost)} lost, ${integer(all.pairsMoved)} moved to another ebook word)`,
  ];
}

function changeLine(book: NamedChange): string {
  return (
    `${signedPoints(vttCoverageChange(book))} points, ` +
    `${percent(vttCoverage(book.before))} to ${percent(vttCoverage(book.after))}  ` +
    book.base +
    (pairsChanged(book) > 0
      ? `  (${integer(pairsChanged(book))} earlier word pairs changed)`
      : "")
  );
}

function totalChangeLine(
  label: string,
  { before, after }: { before: BookTotals; after: BookTotals },
): string {
  const words = matchedWords(after) - matchedWords(before);
  return (
    `${label}: VTT coverage ${percent(vttCoverage(before))} to ${percent(vttCoverage(after))} ` +
    `(${signedPoints(vttCoverage(after) - vttCoverage(before))} points, ` +
    `${words > 0 ? "+" : ""}${integer(words)} words); ` +
    `audio in gaps over ${longGapSeconds} s: ` +
    `${duration(before.secondsInLongGaps)} to ${duration(after.secondsInLongGaps)}`
  );
}

// NUMBERS

function percent(ratio: number): string {
  return `${(ratio * 100).toFixed(2)}%`;
}

function signedPoints(ratio: number): string {
  return `${ratio > 0 ? "+" : ""}${(ratio * 100).toFixed(2)}`;
}

function integer(value: number): string {
  return value.toLocaleString("en-US");
}

function duration(seconds: number): string {
  return seconds < 3600
    ? `${(seconds / 60).toFixed(1)} min`
    : `${(seconds / 3600).toFixed(1)} h`;
}
