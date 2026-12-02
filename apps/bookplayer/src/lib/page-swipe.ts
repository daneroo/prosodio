/**
 * Swipe page turns in the ebook panel: which touches and trackpad wheel
 * streams turn one page, and which wheel events the panel must cancel so the
 * browser never turns them into a back/forward history swipe. Pure: no DOM,
 * no epub.js; EpubReader feeds it event fields and acts on the answers.
 *
 * Direction is the page's: -1 the previous page, +1 the next. A finger or two
 * fingers moving left bring the next page, as in a paper book.
 */

/** A tap may drift this far and still count as a tap (a finger rarely lands
 *  on the same pixel twice); the two taps of a double-tap land at most this
 *  far apart. */
export const TAP_MOVE_PX = 30;
/** The second tap of a double-tap ends within this long of the first: past
 *  the ~300 ms browsers once waited to tell a double-tap-to-zoom, short
 *  enough to be one deliberate gesture. */
export const DOUBLE_TAP_MS = 350;
/** A swipe moves at least this far sideways; well beyond `TAP_MOVE_PX`, so a
 *  swipe can never count as either tap of a double-tap. */
export const SWIPE_MIN_PX = 50;
/** Sideways travel must be at least this many times the vertical travel. */
export const SWIPE_HORIZONTAL_RATIO = 2;
/** A pause this long in a wheel stream ends the swipe: a trackpad swipe and
 *  its momentum tail arrive as one unbroken stream (a frame apart), so the
 *  whole stream turns one page and only a fresh swipe turns the next. */
export const WHEEL_QUIET_MS = 200;
/** `WheelEvent.deltaMode` line units, in pixels (pages use the panel width). */
export const WHEEL_LINE_PX = 16;

export type PageDirection = -1 | 1;

export interface TouchSwipeInput {
  /** Finger travel from touchstart to touchend, in CSS pixels. */
  dx: number;
  dy: number;
  /** Whether the touch was one finger throughout: a second finger makes it a
   *  pinch, not a swipe. */
  oneFinger: boolean;
  /** Whether the text selection changed during the touch: the finger was
   *  selecting text (long press, then drag), not swiping. */
  selectionChanged: boolean;
  /** Whether the page is pinch-zoomed in: a sideways drag then pans. */
  zoomed: boolean;
}

/** Whether the page is pinch-zoomed in: its scale is above the smallest
 *  scale seen at rest. The resting scale is not always 1 (iPad Safari reports
 *  1.25), so an absolute threshold would block every swipe there. */
export function isPinchZoomed(scale: number, restingScale: number): boolean {
  return scale > Math.min(scale, restingScale) * 1.01;
}

/** The page a one-finger touch turns, or null when it is no swipe. */
export function resolveTouchSwipe({
  dx,
  dy,
  oneFinger,
  selectionChanged,
  zoomed,
}: TouchSwipeInput): PageDirection | null {
  if (!oneFinger || selectionChanged || zoomed) return null;
  if (!isSideways(dx, dy)) return null;
  return dx < 0 ? 1 : -1;
}

/** The last lone tap, which a second one nearby soon after makes a
 *  double-tap; null when the next tap can only be a first. */
export interface TapState {
  last: { timeMs: number; x: number; y: number } | null;
}

export const NO_TAP: TapState = { last: null };

export interface TouchEndInput {
  timeMs: number;
  /** Where the touch began, or null when it did not begin as one finger. */
  start: { x: number; y: number } | null;
  end: { x: number; y: number };
  /** Whether the touch ended as one finger throughout: exactly one finger
   *  lifted and none left down. */
  oneFinger: boolean;
  selectionChanged: boolean;
  zoomed: boolean;
}

export type TouchGesture =
  /** One page turn. */
  | { kind: "swipe"; direction: PageDirection }
  /** The second tap of a double-tap: a word activation. */
  | { kind: "double-tap" }
  /** Nothing to act on (a lone tap, a pinch, a scroll). */
  | { kind: "none" };

/** What one finger lifting means: a swipe, the second tap of a double-tap,
 *  or nothing. A touch that moved is never a tap, and it forgets the last
 *  tap, so a tap then a swipe is one page turn and no double-tap. */
export function resolveTouchEnd(
  state: TapState,
  input: TouchEndInput,
): { state: TapState; gesture: TouchGesture } {
  const { start, end } = input;
  if (start === null) return { state: NO_TAP, gesture: { kind: "none" } };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (!input.oneFinger || Math.hypot(dx, dy) > TAP_MOVE_PX) {
    const direction = resolveTouchSwipe({
      dx,
      dy,
      oneFinger: input.oneFinger,
      selectionChanged: input.selectionChanged,
      zoomed: input.zoomed,
    });
    return {
      state: NO_TAP,
      gesture:
        direction === null ? { kind: "none" } : { kind: "swipe", direction },
    };
  }
  const last = state.last;
  if (
    last !== null &&
    input.timeMs - last.timeMs <= DOUBLE_TAP_MS &&
    Math.hypot(end.x - last.x, end.y - last.y) <= TAP_MOVE_PX
  ) {
    return { state: NO_TAP, gesture: { kind: "double-tap" } };
  }
  return {
    state: { last: { timeMs: input.timeMs, x: end.x, y: end.y } },
    gesture: { kind: "none" },
  };
}

/** One wheel stream (a trackpad swipe and its momentum tail). */
export interface WheelSwipeState {
  /** Time of the stream's last event; the stream ends after a quiet pause. */
  lastMs: number;
  /** Travel summed over the stream, in pixels (positive = scroll right/down). */
  sumX: number;
  sumY: number;
  /** The stream already turned its page. */
  turned: boolean;
}

export const NO_WHEEL_STREAM: WheelSwipeState = {
  lastMs: Number.NEGATIVE_INFINITY,
  sumX: 0,
  sumY: 0,
  turned: false,
};

export interface WheelSwipeInput {
  timeMs: number;
  /** Event deltas in pixels (see `wheelPixels`). */
  dx: number;
  dy: number;
  /** Ctrl held: a trackpad pinch (or Ctrl+wheel zoom), left to the browser. */
  ctrlKey: boolean;
}

export interface WheelSwipeStep {
  state: WheelSwipeState;
  /** The page this event turns; at most one per stream. */
  turn: PageDirection | null;
  /** Whether to cancel the event (`preventDefault`). Every event that is not
   *  clearly vertical is cancelled, the stream's first above all: WebKit
   *  makes only a stream's first wheel event cancelable, and an uncancelled
   *  sideways stream becomes a history swipe. */
  cancel: boolean;
}

/** Feed one wheel event to the stream. */
export function stepWheelSwipe(
  previous: WheelSwipeState,
  { timeMs, dx, dy, ctrlKey }: WheelSwipeInput,
): WheelSwipeStep {
  if (ctrlKey) return { state: previous, turn: null, cancel: false };
  const fresh = timeMs - previous.lastMs > WHEEL_QUIET_MS;
  const stream = fresh ? NO_WHEEL_STREAM : previous;
  const sumX = stream.sumX + dx;
  const sumY = stream.sumY + dy;
  const turnNow = !stream.turned && isSideways(sumX, sumY);
  return {
    state: { lastMs: timeMs, sumX, sumY, turned: stream.turned || turnNow },
    turn: turnNow ? (sumX > 0 ? 1 : -1) : null,
    cancel: !(Math.abs(dy) > SWIPE_HORIZONTAL_RATIO * Math.abs(dx)),
  };
}

/** A wheel delta in pixels, whatever the event's `deltaMode`. */
export function wheelPixels(
  delta: number,
  deltaMode: number,
  pagePx: number,
): number {
  if (deltaMode === 1) return delta * WHEEL_LINE_PX;
  if (deltaMode === 2) return delta * pagePx;
  return delta;
}

function isSideways(dx: number, dy: number): boolean {
  return (
    Math.abs(dx) >= SWIPE_MIN_PX &&
    Math.abs(dx) >= SWIPE_HORIZONTAL_RATIO * Math.abs(dy)
  );
}
