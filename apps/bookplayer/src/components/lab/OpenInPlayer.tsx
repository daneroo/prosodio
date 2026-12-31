/**
 * The lab's link into the player at one moment. Where there can't be one, it
 * says why.
 */

import { Link } from "@tanstack/react-router";

import { playerVisit } from "#/lib/player-visit";

export function OpenInPlayer({
  bookId,
  sec,
  audioSec,
  newTab = false,
}: {
  bookId: string;
  sec: number;
  /** The audio's length; null while the library doesn't know it. */
  audioSec: number | null;
  newTab?: boolean;
}) {
  const visit = playerVisit(bookId, sec, audioSec);
  if (!visit) {
    return (
      <span className="text-warning">
        {audioSec === null
          ? "audio length not known yet"
          : "after the end of the audio"}
      </span>
    );
  }
  return (
    <Link
      {...visit}
      target={newTab ? "_blank" : undefined}
      className="text-content underline"
    >
      open in player →
    </Link>
  );
}
