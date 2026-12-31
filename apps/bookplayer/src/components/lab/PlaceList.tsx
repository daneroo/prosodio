/**
 * Places in books, each with its words and, where the audio has that moment, a
 * link into the player. A book can have tens of thousands, so only the rows on
 * screen exist, and a row's content is asked for when it shows.
 */

import type { Excerpt } from "@prosodio/align/excerpt";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef } from "react";

import { formatDuration } from "#/lib/browse";
import { stepBackground } from "#/lib/step-display";

import { formatCount } from "./format.ts";
import { OpenInPlayer } from "./OpenInPlayer.tsx";

export interface PlaceRow {
  bookId: string;
  timeSec: number;
  /** Where the player opens: a matched word, so that the ebook shows it. */
  visitSec: number;
  /** The step that matched it; null for a gap. */
  step: number | null;
  /** Transcript words. */
  words: number;
  /** Ebook words that weren't matched here. */
  ebookWords: number;
  /** `matched` is what is heard here; a gap's words are the ones that weren't. */
  text: Excerpt;
}

const COLUMNS =
  "grid grid-cols-[4rem_3rem_3rem_minmax(0,1fr)_auto] items-baseline gap-x-3";

/** Give it a `key` that changes with the places, so that it starts at the top
 * again. */
export function PlaceList({
  count,
  audioSec,
  rowAt,
}: {
  count: number;
  /** The audio's length; null while the library doesn't know it. */
  audioSec: number | null;
  rowAt: (index: number) => PlaceRow;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => 25,
    overscan: 4,
  });
  return (
    <div className="text-xs tabular-nums text-quiet">
      <div className={`${COLUMNS} border-b border-border py-1 text-faint`}>
        <span>time</span>
        <span>step</span>
        <span className="text-right">words</span>
      </div>
      <div ref={scrollerRef} className="max-h-[60vh] overflow-y-auto">
        <div
          className="relative"
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
          {virtualizer.getVirtualItems().map(({ key, index, start }) => (
            <div
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              className="absolute inset-x-0 top-0"
              style={{ transform: `translateY(${start}px)` }}
            >
              <Row place={rowAt(index)} audioSec={audioSec} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Row({
  place,
  audioSec,
}: {
  place: PlaceRow;
  audioSec: number | null;
}) {
  const { step, ebookWords, text } = place;
  return (
    <div className={`${COLUMNS} border-b border-border py-1`}>
      <span className="text-content">{formatDuration(place.timeSec)}</span>
      <span>
        <i
          className={`mr-1.5 inline-block size-2 ${step === null ? "bg-unmatched" : stepBackground(step)}`}
        />
        {step ?? "gap"}
      </span>
      <span className="text-right">{formatCount(place.words)}</span>
      <span className="break-words max-sm:order-last max-sm:col-span-full">
        {text.before}
        <b className="font-medium text-content">{text.matched}</b>
        {ebookWords > 0 && (
          <span
            className="whitespace-nowrap text-gap-note"
            title="In the ebook, not matched"
          >
            {" "}
            ~{formatCount(ebookWords)} ebook{" "}
            {ebookWords === 1 ? "word" : "words"}~{" "}
          </span>
        )}
        {text.after}
      </span>
      {/* In a tab of its own: coming back would compute the book again and
          lose the place in the list. */}
      <span className="pr-2 max-sm:col-start-5">
        <OpenInPlayer
          bookId={place.bookId}
          sec={place.visitSec}
          audioSec={audioSec}
          newTab
        />
      </span>
    </div>
  );
}
