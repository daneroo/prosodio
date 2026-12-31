/** How a matching step shows, in the player and the lab. Colors go by the
 * step's number, from 1; a list with more steps than names repeats the last. */

import type { MatchingStep } from "@prosodio/align/browser";

const BACKGROUNDS = ["bg-step-1", "bg-step-2", "bg-step-3", "bg-step-4"];
const UNDERLINES = [
  "decoration-step-1",
  "decoration-step-2",
  "decoration-step-3",
  "decoration-step-4",
];

export function stepBackground(step: number): string {
  return nameFor(BACKGROUNDS, step);
}

/** An underline in the step's color, for the words it matched. */
export function stepUnderline(step: number): string {
  return `underline decoration-2 underline-offset-3 ${nameFor(UNDERLINES, step)}`;
}

function nameFor(names: ReadonlyArray<string>, step: number): string {
  return names[Math.min(step, names.length) - 1]!;
}

export function stepRunsIn({
  step,
  gapLimit,
}: MatchingStep & { step: number }): string {
  if (gapLimit !== undefined) return `gaps to ${gapLimit}`;
  return step === 1 ? "whole book" : "every gap";
}
