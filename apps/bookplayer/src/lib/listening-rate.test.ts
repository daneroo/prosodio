import { describe, expect, test } from "bun:test";

import { START_RATE, nextListeningRate, roundRate } from "./listening-rate.ts";
import { playbackTimes } from "./playback-times.ts";
import { START, applyTick, readClock } from "./remote-clock.ts";
import type { ListeningRate } from "./listening-rate.ts";
import type { RemoteClock, TickKind } from "./remote-clock.ts";

/** The shown rate after each tick the clock read as `[rate, kind]`. */
function shownAfter(ticks: Array<number | [number, TickKind]>): Array<number> {
  let rate: ListeningRate = START_RATE;
  return ticks.map((tick) => {
    const [exact, kind] =
      typeof tick === "number" ? [tick, "steady" as const] : tick;
    rate = nextListeningRate(rate, {
      clock: { last: null, rate: exact },
      kind,
    });
    return rate.shown;
  });
}

describe("rounded rate", () => {
  test.each([
    [1, 1],
    [1.274, 1.25],
    [1.276, 1.3],
    [1.3, 1.3],
    [1.7000000000000002, 1.7],
    [0.5, 0.5],
    [2.99, 3],
  ])("%p is %p", (exact, rounded) => {
    expect(roundRate(exact)).toBe(rounded);
  });
});

describe("listening rate", () => {
  test("a speed change shows at once, mixed tick included", () => {
    expect(shownAfter([1.7, 1.7, 1.5, 1.3])).toEqual([1.7, 1.7, 1.5, 1.3]);
  });

  test("one tick past the next step changes nothing", () => {
    expect(shownAfter([1.3, 1.33, 1.27, 1.33, 1.27])).toEqual([
      1.3, 1.3, 1.3, 1.3, 1.3,
    ]);
  });

  test("a first tick on the wrong step is corrected by the next", () => {
    expect(shownAfter([1.27, 1.33, 1.28])).toEqual([1.25, 1.3, 1.3]);
  });

  test("a change of one step shows within four ticks", () => {
    const shown = shownAfter([1.3, 1.3, 1.3, 1.3, 1.35, 1.35, 1.35, 1.35]);
    expect(shown.at(-1)).toBe(1.35);
  });

  test("a tick that says nothing about the rate changes nothing", () => {
    expect(
      shownAfter([1.3, [1.9, "jump"], [1.9, "after-gap"], [1.9, "first"]]),
    ).toEqual([1.3, 1.3, 1.3, 1.3]);
  });
});

describe("jittery ticks at a steady rate", () => {
  // The Android app at 1.3×: a tick about every 15 s, received up to 0.4 s late.
  const RATE = 1.3;
  const DURATION = 6 * 3600;
  const LATE_SEC = [0, 0.4, 0.1, 0.35, 0, 0.3, 0.4, 0, 0.2, 0.4, 0.05, 0.4];
  const ticks = LATE_SEC.map((late, i) => {
    const sentAt = i * 15 + (i % 3) / 2;
    return { sentAt, receivedAt: sentAt + late };
  });

  test("the rate holds and the times count down smoothly", () => {
    let clock: RemoteClock = START;
    let rate = START_RATE;
    const exactRates = new Set<number>();
    const left: Array<number> = [];
    const position: Array<number> = [];
    ticks.forEach((tick, i) => {
      const applied = applyTick(clock, {
        itemId: "A",
        audioPosition: 3600 + tick.sentAt * RATE,
        duration: DURATION,
        receivedAt: tick.receivedAt * 1000,
      });
      clock = applied.clock;
      rate = nextListeningRate(rate, applied);
      // The first ticks find the rate.
      if (i < 3) return;
      exactRates.add(roundRate(clock.rate));
      expect(rate.shown).toBe(RATE);
      const nextAt = ticks[i + 1]?.receivedAt ?? tick.receivedAt + 15;
      for (let at = Math.ceil(tick.receivedAt); at < nextAt; at += 1) {
        const { book } = playbackTimes({
          audioPosition: readClock(clock, at * 1000)?.audioPosition ?? null,
          duration: DURATION,
          rate: rate.shown,
          audioChapters: null,
        });
        left.push(book.left ?? NaN);
        position.push(book.position ?? NaN);
      }
    });

    // The jitter is real: rounding each tick's rate would have flickered.
    expect(exactRates.size).toBeGreaterThan(1);
    expect(left.length).toBeGreaterThan(100);
    // Every second takes about a second off, a new tick's correction included.
    for (let i = 1; i < left.length; i += 1) {
      expect(
        Math.abs((left[i - 1] ?? NaN) - (left[i] ?? NaN) - 1),
      ).toBeLessThan(1);
      expect(
        Math.abs((position[i] ?? NaN) - (position[i - 1] ?? NaN) - 1),
      ).toBeLessThan(1);
    }
  });
});
