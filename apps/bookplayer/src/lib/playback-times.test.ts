import { describe, expect, test } from "bun:test";

import { playbackTimes } from "./playback-times.ts";
import type { PlaybackTimesInput, Timeline } from "./playback-times.ts";
import { START, applyTick, readClock } from "./remote-clock.ts";

const UNKNOWN: Timeline = { position: null, left: null, progress: null };

/** Three chapters of a 1000 s book, after 10 s of opening credits. */
const CHAPTERS = [{ startSec: 10 }, { startSec: 200 }, { startSec: 600 }];

const times = (input: Partial<PlaybackTimesInput>) =>
  playbackTimes({
    audioPosition: 300,
    duration: 1000,
    rate: 1,
    audioChapters: CHAPTERS,
    ...input,
  });

describe("listening time", () => {
  test.each([
    ["1×", 1, 300, 700],
    ["1.25×", 1.25, 240, 560],
    ["0.5×", 0.5, 600, 1400],
    ["2×", 2, 150, 350],
  ])("the book at %s", (_, rate, position, left) => {
    const { book } = times({ rate });
    expect(book.position).toBeCloseTo(position);
    expect(book.left).toBeCloseTo(left);
    // A share of the book, whatever the rate.
    expect(book.progress).toBeCloseTo(0.3);
  });

  test.each([
    ["1×", 1, 100, 300],
    ["1.25×", 1.25, 80, 240],
    ["1.5×", 1.5, 200 / 3, 200],
  ])("the chapter at %s", (_, rate, position, left) => {
    const { chapter } = times({ rate });
    expect(chapter?.position).toBeCloseTo(position);
    expect(chapter?.left).toBeCloseTo(left);
    expect(chapter?.progress).toBeCloseTo(0.25);
  });
});

describe("audio chapters", () => {
  test.each([
    // [audio position, position in the chapter, left in it]
    ["before the first", 4, 4, 6],
    ["at the start of the first", 10, 0, 190],
    ["just before a boundary", 199, 189, 1],
    ["on a boundary, in the next one", 200, 0, 400],
    ["in the last, which runs to the end", 900, 300, 100],
    ["at the end of the book", 1000, 400, 0],
    ["past the end of the book", 1003, 400, 0],
    ["before the start of the book", -1, 0, 10],
  ])("%s", (_, audioPosition, position, left) => {
    expect(times({ audioPosition }).chapter).toMatchObject({ position, left });
  });

  test("fewer than two: no chapter timeline, the book's stays", () => {
    for (const audioChapters of [[], [{ startSec: 0 }]]) {
      const { chapter, book } = times({ audioChapters });
      expect(chapter).toBeNull();
      expect(book.position).toBe(300);
    }
  });

  test("not known yet: a timeline of unknowns", () => {
    expect(times({ audioChapters: null }).chapter).toEqual(UNKNOWN);
  });
});

describe("unknown", () => {
  test("audio position: nothing is known", () => {
    expect(times({ audioPosition: null })).toEqual({
      chapter: UNKNOWN,
      book: UNKNOWN,
    });
  });

  test.each([null, 0])(
    "duration %p: no time left, except before the last chapter",
    (duration) => {
      expect(times({ duration })).toEqual({
        chapter: { position: 100, left: 300, progress: 0.25 },
        book: { position: 300, left: null, progress: null },
      });
      expect(times({ duration, audioPosition: 700 }).chapter).toEqual({
        position: 100,
        left: null,
        progress: null,
      });
    },
  );
});

test("jittery ticks at a steady rate: the times count down smoothly", () => {
  const duration = 6 * 3600;
  // 1.3×, a tick every 15 s, received up to 0.25 s late.
  const ticks = [0, 0.25, 0.05, 0.2, 0, 0.25, 0.1, 0, 0.25, 0].map(
    (late, i) => ({
      itemId: "A",
      audioPosition: 600 + i * 15 * 1.3,
      duration,
      receivedAt: (i * 15 + late) * 1000,
    }),
  );
  let clock = START;
  const left: Array<number> = [];
  for (let now = 0; now <= 140_000; now += 1000) {
    while (ticks[0] && ticks[0].receivedAt <= now) {
      clock = applyTick(clock, ticks[0]).clock;
      ticks.shift();
    }
    const { book } = playbackTimes({
      audioPosition: readClock(clock, now)?.audioPosition ?? null,
      duration,
      rate: clock.rate,
      audioChapters: null,
    });
    // The second tick is the first to give a rate.
    if (now > 16_000) left.push(book.left ?? NaN);
  }

  // Each second takes one second off, give or take the delay of a tick.
  const steps = left.slice(1).map((now, i) => (left[i] ?? NaN) - now);
  expect(Math.min(...steps)).toBeGreaterThan(0.7);
  expect(Math.max(...steps)).toBeLessThan(1.3);
});
