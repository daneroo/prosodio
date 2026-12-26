/**
 * Follow player: Bookplayer plays no audio and follows another
 * audiobookshelf client's playback. Owns the follow session, and feeds the
 * shared PlayerView the remote clock's audio position for this book, refreshed
 * several times a second, and the shared bottom bar what it shows. No audio
 * element and no keyboard control of the audio.
 *
 * Book switch: when audiobookshelf moves to an item that resolves to another
 * book, navigate there, still following (the session keeps the offset and
 * rate). An unmatched item leaves this book in place with a message.
 */
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { BottomBar } from "#/components/BottomBar";
import { FollowIcons, FollowMessage } from "#/components/FollowStatus";
import { PlayerView } from "#/components/PlayerView";
import { Timelines } from "#/components/Timelines";
import { FollowAudioSettings } from "#/components/settings/FollowAudioSettings";
import { PlayerSettings } from "#/components/settings/PlayerSettings";
import { useAudioChapters } from "#/lib/audio-chapters-load";
import { readFollowedPosition, useFollowSession } from "#/lib/follow-session";
import { followStatus, formatTickAge } from "#/lib/follow-status";
import { playbackTimes } from "#/lib/playback-times";
import { formatRate } from "#/lib/rate";
import { useNow } from "#/lib/use-now";
import type { FollowState } from "#/lib/follow-session";
import type { ClockReading } from "#/lib/remote-clock";
import type { BookRow } from "#/server/library";
import type { FollowConfig } from "#/server/follow";

const REFRESH_MS = 200;

export function FollowPlayer({
  book,
  config,
}: {
  book: BookRow;
  config: FollowConfig;
}) {
  return config.configured ? (
    <ConnectedFollowPlayer book={book} url={config.url} />
  ) : (
    <FollowView book={book} session={null} reading={null} />
  );
}

function ConnectedFollowPlayer({ book, url }: { book: BookRow; url: string }) {
  const session = useFollowSession(url);
  const now = useNow(REFRESH_MS);
  const reading = readFollowedPosition(session, book.id, now);

  const navigate = useNavigate();
  const followedBookId = session.followed?.bookId;
  useEffect(() => {
    if (!followedBookId || followedBookId === book.id) return;
    // Replace, so Back doesn't land on a follow view that would switch
    // straight back here.
    void navigate({
      to: "/player/$bookId",
      params: { bookId: followedBookId },
      search: { follow: "audiobookshelf" },
      replace: true,
    });
  }, [followedBookId, book.id, navigate]);

  return <FollowView book={book} session={session} reading={reading} />;
}

/** `session` is null when follow mode is not configured; `reading` is null
 *  while this book has no audio position. */
function FollowView({
  book,
  session,
  reading,
}: {
  book: BookRow;
  session: FollowState | null;
  reading: ClockReading | null;
}) {
  const audioChapters = useAudioChapters(book.id);
  const status = followStatus(session, reading);
  const settings = (
    <PlayerSettings
      book={book}
      audio={
        <FollowAudioSettings bookId={book.id} offsetSec={session?.offsetSec} />
      }
    />
  );
  return (
    <PlayerView
      book={book}
      audioPosition={reading?.audioPosition ?? null}
      settings={settings}
      bottomBar={
        <BottomBar
          settings={settings}
          lead={
            <>
              <FollowIcons status={status} />
              {session && reading && (
                <>
                  {/* As wide as its longest text, so nothing beside it moves. */}
                  <span
                    className="w-[4ch] text-right"
                    title="Since the last tick"
                  >
                    {formatTickAge(reading.tickAgeMs)}
                  </span>
                  <span title="Rate">{formatRate(session.clock.rate)}</span>
                </>
              )}
            </>
          }
        >
          {session && reading ? (
            <Timelines
              times={playbackTimes({
                audioPosition: reading.audioPosition,
                // The library has none until its scan has read the file.
                duration:
                  book.durationSec ?? session.clock.last?.duration ?? null,
                rate: session.clock.rate,
                audioChapters,
              })}
            />
          ) : (
            <FollowMessage status={status} />
          )}
        </BottomBar>
      }
    />
  );
}
