import { z } from "zod";

import { matchingStepSchema } from "./artifact.ts";
import { gapSizes } from "./evaluation.ts";

/**
 * What a full run keeps: counts per book, no text from the books. The types of
 * the evaluation's counts are inferred from here, so the file and the numbers
 * computed in memory can't drift apart.
 */

/** Raised when a file written before a change must not be read any more. */
export const RUN_RESULTS_VERSION = 1;

const count = z.number().int().nonnegative();

const stepCountsSchema = z.strictObject({
  wordsGained: count,
  // Transcript words still unmatched once this step is done, one number per
  // entry of `gapSizes`. They add up to all the unmatched words.
  unmatchedByGapSize: z.array(count).length(gapSizes.length),
});

export const bookCountsSchema = z.strictObject({
  /** Transcript words. */
  words: count,
  /** Transcribed with an English-only model. */
  english: z.boolean(),
  steps: z.array(stepCountsSchema),
  /** Seconds of audio in gaps longer than `longGapSeconds`, after all steps. */
  secondsInLongGaps: z.number().nonnegative(),
});

export const runResultsSchema = z.strictObject({
  version: z.literal(RUN_RESULTS_VERSION),
  root: z.string(),
  /** When the run was complete. */
  date: z.iso.datetime(),
  /** The steps every book was aligned with. */
  steps: z.array(matchingStepSchema),
  books: z.array(
    bookCountsSchema.extend({
      /** The library's book id. */
      id: z.string(),
      base: z.string(),
    }),
  ),
});

export type BookCounts = z.infer<typeof bookCountsSchema>;
export type RunResults = z.infer<typeof runResultsSchema>;
