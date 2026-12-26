/**
 * The rate's steps and range, the same in both player modes: local mode sets
 * the rate, follow mode's remote clock measures it.
 */

export const MIN_RATE = 0.5;
export const MAX_RATE = 3;

/** Steps per 1×: whole numbers divide exactly, 0.05 doesn't. */
const STEPS = 20;

/** One 0.05 step in `direction`, held to the range. */
export function stepRate(rate: number, direction: 1 | -1): number {
  return clamp(snapRate(rate + direction / STEPS));
}

export function canStepRate(rate: number): { down: boolean; up: boolean } {
  return { down: rate > MIN_RATE, up: rate < MAX_RATE };
}

/** A stored value as a rate, or 1 when missing or unparseable. */
export function parseStoredRate(raw: string | null): number {
  if (raw === null || raw.trim() === "") return 1;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? clamp(snapRate(parsed)) : 1;
}

export function formatRate(rate: number): string {
  return `${rate.toFixed(2)}×`;
}

/** The nearest step, whatever the range. */
export function snapRate(rate: number): number {
  return Math.round(rate * STEPS) / STEPS;
}

function clamp(rate: number): number {
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}
