/**
 * Swipe page turns in the ebook panel: which touches and trackpad wheel
 * streams turn one page, and which wheel events the panel must cancel so the
 * browser never turns them into a back/forward history swipe. Pure: no DOM,
 * no epub.js; EpubReader feeds it event fields and acts on the answers.
 *
 * Direction is the page's: -1 the previous page, +1 the next. A finger or two
 * fingers moving left bring the next page, as in a paper book.
 */

/** A swipe moves at least this far sideways; well beyond the 30 px a tap may
 *  drift, so a swipe can never count as either tap of a double-tap. */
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
