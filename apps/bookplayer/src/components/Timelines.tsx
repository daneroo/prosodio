/**
 * The audio chapter's and the book's timelines: position, progress, time left.
 * They only show; nothing here seeks. One above the other where the space
 * they are given allows, whatever the device; otherwise one, and a tap
 * switches to the other.
 */

import { formatCompactDuration } from "#/lib/browse";
import type { PlaybackTimes, Timeline } from "#/lib/playback-times";
import { createStore, useStore } from "#/lib/store";

/** Which one shows where there is room for one. Outside the component, so it
 *  survives a book switch and a message taking the timelines' place. */
const narrowChoice = createStore<"chapter" | "book">("chapter");

export function Timelines({ times }: { times: PlaybackTimes }) {
  const narrowShows = useStore(narrowChoice);
  const { chapter, book } = times;
  const showsChapter = chapter !== null && narrowShows === "chapter";
  const other = showsChapter ? "book" : "chapter";
  return (
    <div className="@container">
      <div className="hidden grid-cols-[auto_1fr_auto] gap-x-3 @xs:grid">
        {chapter && <WideTimeline label="Audio chapter" timeline={chapter} />}
        <WideTimeline label="Book" timeline={book} />
      </div>
      <button
        type="button"
        onClick={() => narrowChoice.set(other)}
        disabled={chapter === null}
        className="block w-full touch-manipulation py-2 outline-none focus-visible:ring-2 focus-visible:ring-focus @xs:hidden"
        title={
          chapter
            ? `Show the ${other === "book" ? "book" : "audio chapter"}'s times`
            : undefined
        }
      >
        <NarrowTimeline timeline={showsChapter ? chapter : book} />
      </button>
    </div>
  );
}

function WideTimeline({
  label,
  timeline,
}: {
  label: string;
  timeline: Timeline;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="col-span-full grid grid-cols-subgrid items-center"
    >
      <span className="text-right">{positionText(timeline)}</span>
      <Track timeline={timeline} />
      <span className="text-right">{leftText(timeline)}</span>
    </div>
  );
}

function NarrowTimeline({ timeline }: { timeline: Timeline }) {
  return (
    <>
      <span className="flex justify-between gap-2">
        <span>{positionText(timeline)}</span>
        <span>{leftText(timeline)}</span>
      </span>
      <Track timeline={timeline} />
    </>
  );
}

function Track({ timeline }: { timeline: Timeline }) {
  return (
    <span
      aria-hidden
      className="block h-0.5 overflow-hidden rounded-full bg-raised"
    >
      <span
        className="block h-full bg-primary"
        style={{ width: `${(timeline.progress ?? 0) * 100}%` }}
      />
    </span>
  );
}

const UNKNOWN = "—";

function positionText({ position }: Timeline): string {
  return position === null ? UNKNOWN : formatCompactDuration(position);
}

function leftText({ left }: Timeline): string {
  return left === null ? UNKNOWN : `−${formatCompactDuration(left)}`;
}
