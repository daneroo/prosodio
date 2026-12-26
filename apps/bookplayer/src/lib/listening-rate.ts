/**
 * Listening rate: the rate as it is shown and as listening times use it,
 * always a multiple of 0.05. Pure, and one way: the remote clock keeps its
 * exact rate for the audio position and never reads this one.
 *
 * Rounding each tick's rate would flicker. Ticks come 10 to 15 s apart, so a
 * few tenths of a second of network delay move the derived rate past the next
 * step, and one step is 10 minutes of the time left in a 6 hour book. The
 * average of the last few ticks holds still, since one tick's delay is the
 * next one's lead. A speed change starts the average over.
 */
import type { RemoteClock, TickKind } from "#/lib/remote-clock";

/** Steps per 1×: whole numbers divide exactly, 0.05 doesn't. */
const STEPS = 20;

/** Ticks to average: about a minute, so a small speed change shows by then. */
const AVERAGED_TICKS = 4;

/** Off the average by this much, it is a speed change, not jitter. */
const SPEED_CHANGE = 0.1;

export interface ListeningRate {
  /** A multiple of 0.05. */
  shown: number;
  /** The exact rates it averages, latest last. */
  recent: ReadonlyArray<number>;
}

export const START_RATE: ListeningRate = { shown: 1, recent: [] };

export function roundRate(rate: number): number {
  return Math.round(rate * STEPS) / STEPS;
}

/** After a tick, given what the remote clock made of it. */
export function nextListeningRate(
  current: ListeningRate,
  { clock, kind }: { clock: RemoteClock; kind: TickKind },
): ListeningRate {
  // Any other tick keeps the clock's rate: it says nothing new about it.
  if (kind !== "steady") return current;
  const changed =
    Math.abs(clock.rate - average(current.recent)) >= SPEED_CHANGE;
  const recent = [...(changed ? [] : current.recent), clock.rate].slice(
    -AVERAGED_TICKS,
  );
  return { shown: roundRate(average(recent)), recent };
}

/** NaN for none, which no comparison calls a change. */
function average(rates: ReadonlyArray<number>): number {
  return rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
}
