/** The two moments the lab compares: after the first steps, and after the last. */

import type { Counts } from "@prosodio/align/evaluation";

/** The later steps, with their short phrases, are the ones to judge: the lab
 * compares with what these first ones leave. */
export const EARLIER_STEPS = 2;

/** The counts after the earlier steps, to compare, and after the last one. */
export function momentsToCompare({ words, steps }: Counts) {
  return [
    ...(steps.length > EARLIER_STEPS ? [EARLIER_STEPS] : []),
    steps.length,
  ].map((done) => ({
    done,
    last: done === steps.length,
    label: `after step ${done}`,
    counts: { words, steps: steps.slice(0, done) },
  }));
}
