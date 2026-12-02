import { describe, expect, test } from "bun:test";

import {
  DOUBLE_TAP_MS,
  NO_TAP,
  NO_WHEEL_STREAM,
  SWIPE_MIN_PX,
  TAP_MOVE_PX,
  WHEEL_QUIET_MS,
  isPinchZoomed,
  resolveTouchEnd,
  resolveTouchSwipe,
  stepWheelSwipe,
  wheelPixels,
} from "#/lib/page-swipe";
import type {
  TouchEndInput,
  TouchGesture,
  WheelSwipeInput,
  WheelSwipeState,
} from "#/lib/page-swipe";

const touch = {
  dx: 0,
  dy: 0,
  oneFinger: true,
  selectionChanged: false,
  zoomed: false,
};

describe("resolveTouchSwipe", () => {
  test("a finger moving left turns to the next page, right to the previous", () => {
    expect(resolveTouchSwipe({ ...touch, dx: -120, dy: 10 })).toBe(1);
    expect(resolveTouchSwipe({ ...touch, dx: 120, dy: -10 })).toBe(-1);
  });

  test("a short move is no swipe, and the shortest swipe outruns a tap's drift", () => {
    expect(resolveTouchSwipe({ ...touch, dx: -(SWIPE_MIN_PX - 1) })).toBe(null);
    expect(resolveTouchSwipe({ ...touch, dx: -SWIPE_MIN_PX })).toBe(1);
    expect(SWIPE_MIN_PX).toBeGreaterThan(TAP_MOVE_PX);
  });

  test("a mostly vertical or diagonal drag is no swipe", () => {
    expect(resolveTouchSwipe({ ...touch, dx: -60, dy: 200 })).toBe(null);
    expect(resolveTouchSwipe({ ...touch, dx: -100, dy: 60 })).toBe(null);
  });

  test("a pinch, a text selection or a zoomed page is no swipe", () => {
    const swipe = { ...touch, dx: -150 };
    expect(resolveTouchSwipe({ ...swipe, oneFinger: false })).toBe(null);
    expect(resolveTouchSwipe({ ...swipe, selectionChanged: true })).toBe(null);
    expect(resolveTouchSwipe({ ...swipe, zoomed: true })).toBe(null);
  });
});

/** Feed touches (each from its start to its end) and collect the page turns
 *  and word activations they make. */
function touches(
  list: Array<
    Partial<TouchEndInput> & {
      timeMs: number;
      from: [number, number];
      to?: [number, number];
    }
  >,
) {
  let state = NO_TAP;
  const gestures: Array<TouchGesture["kind"]> = [];
  const turns: Array<number> = [];
  for (const { from, to = from, ...rest } of list) {
    const step = resolveTouchEnd(state, {
      start: { x: from[0], y: from[1] },
      end: { x: to[0], y: to[1] },
      oneFinger: true,
      selectionChanged: false,
      zoomed: false,
      ...rest,
    });
    state = step.state;
    gestures.push(step.gesture.kind);
    if (step.gesture.kind === "swipe") turns.push(step.gesture.direction);
  }
  return {
    turns,
    activations: gestures.filter((kind) => kind === "double-tap").length,
  };
}

describe("resolveTouchEnd", () => {
  test("two taps close in time and place are one word activation", () => {
    const result = touches([
      { timeMs: 0, from: [100, 100] },
      { timeMs: 200, from: [110, 105] },
    ]);
    expect(result).toEqual({ turns: [], activations: 1 });
  });

  test("a tap then a swipe from the same spot is one page turn, no activation", () => {
    const result = touches([
      { timeMs: 0, from: [100, 100] },
      { timeMs: 150, from: [100, 100], to: [100 - SWIPE_MIN_PX - 20, 104] },
    ]);
    expect(result).toEqual({ turns: [1], activations: 0 });
  });

  test("a swipe then a tap is no double-tap", () => {
    const result = touches([
      { timeMs: 0, from: [200, 100], to: [80, 100] },
      { timeMs: 150, from: [80, 100] },
    ]);
    expect(result).toEqual({ turns: [1], activations: 0 });
  });

  test("taps too far apart in time or place are not a double-tap", () => {
    expect(
      touches([
        { timeMs: 0, from: [100, 100] },
        { timeMs: DOUBLE_TAP_MS + 1, from: [100, 100] },
      ]).activations,
    ).toBe(0);
    expect(
      touches([
        { timeMs: 0, from: [100, 100] },
        { timeMs: 100, from: [100 + TAP_MOVE_PX + 1, 100] },
      ]).activations,
    ).toBe(0);
  });

  test("a second finger cancels the pending tap", () => {
    const result = touches([
      { timeMs: 0, from: [100, 100] },
      { timeMs: 100, from: [100, 100], oneFinger: false },
      { timeMs: 200, from: [100, 100] },
    ]);
    expect(result).toEqual({ turns: [], activations: 0 });
  });
});

/** Feed a stream of wheel events; collect the turns and cancels. */
function run(
  events: Array<Partial<WheelSwipeInput> & { timeMs: number }>,
  start: WheelSwipeState = NO_WHEEL_STREAM,
) {
  let state = start;
  const turns: Array<number> = [];
  const cancels: Array<boolean> = [];
  for (const event of events) {
    const step = stepWheelSwipe(state, {
      dx: 0,
      dy: 0,
      ctrlKey: false,
      ...event,
    });
    state = step.state;
    if (step.turn !== null) turns.push(step.turn);
    cancels.push(step.cancel);
  }
  return { state, turns, cancels };
}

/** A trackpad swipe: deltas ramp up, then a long momentum tail decays, one
 *  event per frame. */
function trackpadSwipe(startMs: number, sign: 1 | -1) {
  const deltas = [2, 6, 14, 30, 45, 40, 32, 25, 19, 14, 10, 7, 5, 3, 2, 1, 1];
  const tail = Array.from({ length: 60 }, () => 1);
  return [...deltas, ...tail].map((d, i) => ({
    timeMs: startMs + i * 16,
    dx: sign * d,
    dy: i % 3 === 0 ? 1 : 0,
  }));
}

describe("stepWheelSwipe", () => {
  test("one trackpad swipe, momentum tail included, turns exactly one page", () => {
    expect(run(trackpadSwipe(0, 1)).turns).toEqual([1]);
    expect(run(trackpadSwipe(0, -1)).turns).toEqual([-1]);
  });

  test("a fresh swipe after a quiet pause turns the next page", () => {
    const first = trackpadSwipe(0, 1);
    const lastMs = first.at(-1)?.timeMs ?? 0;
    const second = trackpadSwipe(lastMs + WHEEL_QUIET_MS + 1, 1);
    expect(run([...first, ...second]).turns).toEqual([1, 1]);
  });

  test("a swipe started inside the pause belongs to the same stream", () => {
    const first = trackpadSwipe(0, 1);
    const lastMs = first.at(-1)?.timeMs ?? 0;
    const second = trackpadSwipe(lastMs + WHEEL_QUIET_MS, 1);
    expect(run([...first, ...second]).turns).toEqual([1]);
  });

  test("a small sideways nudge turns nothing", () => {
    const nudge = [3, 5, 6, 5, 3].map((dx, i) => ({ timeMs: i * 16, dx }));
    expect(run(nudge).turns).toEqual([]);
  });

  test("a vertical scroll turns nothing and is never cancelled", () => {
    const scroll = [4, 12, 30, 60, 40, 20].map((dy, i) => ({
      timeMs: i * 16,
      dx: i === 2 ? 3 : 0,
      dy,
    }));
    const { turns, cancels } = run(scroll);
    expect(turns).toEqual([]);
    expect(cancels.every((c) => !c)).toBe(true);
  });

  test("sideways and still events are cancelled, the stream's first included", () => {
    const { cancels } = run([
      { timeMs: 0, dx: 0, dy: 0 },
      { timeMs: 16, dx: 2, dy: 3 },
      { timeMs: 32, dx: 20, dy: 1 },
    ]);
    expect(cancels).toEqual([true, true, true]);
  });

  test("a trackpad pinch (ctrl) is neither counted nor cancelled", () => {
    const pinch = [1, 2, 3].map((i) => ({
      timeMs: i * 16,
      dx: 80,
      ctrlKey: true,
    }));
    const { state, turns, cancels } = run(pinch);
    expect(turns).toEqual([]);
    expect(cancels).toEqual([false, false, false]);
    expect(state).toEqual(NO_WHEEL_STREAM);
  });

  test("one mouse tilt-wheel notch turns one page", () => {
    expect(run([{ timeMs: 0, dx: -120 }]).turns).toEqual([-1]);
  });
});

describe("wheelPixels", () => {
  test("pixels, lines and pages", () => {
    expect(wheelPixels(7, 0, 800)).toBe(7);
    expect(wheelPixels(3, 1, 800)).toBe(48);
    expect(wheelPixels(-1, 2, 800)).toBe(-800);
  });
});

describe("isPinchZoomed", () => {
  test("a resting scale above 1 (iPad Safari's 1.25) is not zoomed", () => {
    expect(isPinchZoomed(1.25, 1.25)).toBe(false);
  });
  test("zoomed in beyond the resting scale", () => {
    expect(isPinchZoomed(2, 1.25)).toBe(true);
  });
  test("before any resting scale is known, the current one is the rest", () => {
    expect(isPinchZoomed(1.25, Number.POSITIVE_INFINITY)).toBe(false);
  });
});
