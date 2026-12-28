import { alignConfig, type MatchingStep } from "@prosodio/align";

/**
 * Matching steps as typed on the command line: phrase lengths in order, each
 * with an optional gap limit ("6,4,3:60"), or "shipped" for the steps the
 * player uses.
 */

export function parseSteps(text: string): readonly MatchingStep[] {
  if (text === "shipped") return alignConfig.steps;
  return text.split(",").map((part) => {
    const match = /^([1-9]\d*)(?::(\d+))?$/.exec(part.trim());
    if (!match) {
      throw new Error(
        `"${text}" is not a list of steps; write phrase lengths, each with an optional gap limit, like "6,4,3:60"`,
      );
    }
    const [, phraseLength, gapLimit] = match;
    return {
      phraseLength: Number(phraseLength),
      ...(gapLimit !== undefined && { gapLimit: Number(gapLimit) }),
    };
  });
}

/** The inverse, for showing which steps ran. */
export function formatSteps(steps: readonly MatchingStep[]): string {
  return steps
    .map(({ phraseLength, gapLimit }) =>
      gapLimit === undefined
        ? `${phraseLength}`
        : `${phraseLength}:${gapLimit}`,
    )
    .join(",");
}
