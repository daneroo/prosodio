/**
 * How big the gaps are: words not matched by size of gap, for one book or many
 * together, after the matcher's first steps and after its last.
 */

import { gapSizes, matchedWords } from "@prosodio/align/evaluation";
import type { Counts } from "@prosodio/align/evaluation";

import { formatCount } from "./format.ts";
import { Histogram } from "./Histogram.tsx";
import { momentsToCompare } from "./step-moments.ts";

export function GapSizeHistogram({
  counts,
  format = formatCount,
  selected,
  onSelect,
}: {
  counts: Counts;
  format?: (words: number) => string;
  /** For the bars of what is still not matched: an index in `gapSizes`. */
  selected?: number;
  onSelect?: (size: number) => void;
}) {
  return (
    <Histogram
      title="Words not matched, by size of gap in words"
      labels={gapSizes.map((size) => size.label)}
      format={format}
      series={momentsToCompare(counts).map(
        ({ label, last, counts: { words, steps } }) => ({
          label,
          total: formatCount(words - matchedWords({ steps })),
          color: last ? "bg-unmatched" : "bg-bar-before",
          values: steps.at(-1)?.unmatchedByGapSize ?? [],
          ...(last && { selected, onSelect }),
        }),
      )}
    />
  );
}
