/** Background per matching step, in the order they run; a list with more steps
 * than names repeats the last. */
const STEP_BACKGROUNDS = ["bg-step-1", "bg-step-2", "bg-step-3", "bg-step-4"];

export function stepBackground(stepIndex: number): string {
  return STEP_BACKGROUNDS[Math.min(stepIndex, STEP_BACKGROUNDS.length - 1)]!;
}
