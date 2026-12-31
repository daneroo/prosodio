/**
 * Local player (local mode): Bookplayer's own audio. Owns the audio element
 * and Space play/pause (via useAudioTransport), feeds the audio position and
 * skip into the shared PlayerView, which owns the transcript panel and the
 * arrow keys, and gives the shared bottom bar and settings panel their audio
 * content.
 */

import { Pause, Play } from "lucide-react";

import { BottomBar } from "#/components/BottomBar";
import { PlayerView } from "#/components/PlayerView";
import { LocalAudioSettings } from "#/components/settings/LocalAudioSettings";
import { PlayerSettings } from "#/components/settings/PlayerSettings";
import { Timelines } from "#/components/Timelines";
import { useAudioChapters } from "#/lib/audio-chapters-load";
import { useAudioTransport } from "#/lib/audio-transport";
import { playbackTimes } from "#/lib/playback-times";
import { formatRate } from "#/lib/rate";
import type { BookRow } from "#/server/library";

export function LocalPlayer({
  book,
  visitTime,
}: {
  book: BookRow;
  /** Present: a visit, opened at this time (lib/player-visit.ts). */
  visitTime?: number;
}) {
  const audio = useAudioTransport(book.id, visitTime);
  const audioChapters = useAudioChapters(book.id);
  const settings = (
    <PlayerSettings
      book={book}
      audio={
        // Nothing to skip or turn down without audio.
        !audio.error && (
          <LocalAudioSettings
            speed={audio.speed}
            volume={audio.volume}
            onSkip={audio.skip}
            onStepSpeed={audio.stepSpeed}
            onVolume={audio.setVolume}
          />
        )
      }
    />
  );

  return (
    <PlayerView
      book={book}
      visitTime={visitTime}
      audioPosition={audio.currentTime}
      onSeek={audio.seek}
      onSkip={audio.skip}
      settings={settings}
      bottomBar={
        <>
          <audio
            ref={audio.ref}
            src={`/api/audio/${book.id}`}
            preload="metadata"
          />
          <BottomBar
            settings={settings}
            lead={
              !audio.error && (
                <>
                  <PlayButton
                    playing={audio.playing}
                    onToggle={audio.togglePlay}
                  />
                  <span title="Rate">{formatRate(audio.speed)}</span>
                </>
              )
            }
          >
            {audio.error ? (
              <AudioUnavailable reason={audio.error} />
            ) : (
              <Timelines
                times={playbackTimes({
                  audioPosition: audio.currentTime,
                  duration: book.durationSec,
                  rate: audio.speed,
                  audioChapters,
                })}
              />
            )}
          </BottomBar>
        </>
      }
    />
  );
}

function PlayButton({
  playing,
  onToggle,
}: {
  playing: boolean;
  onToggle: () => void;
}) {
  const Icon = playing ? Pause : Play;
  return (
    <button
      type="button"
      onClick={onToggle}
      className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-full bg-primary text-on-primary outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
      aria-label={playing ? "Pause" : "Play"}
    >
      <Icon className={`h-4 w-4 ${playing ? "" : "ml-0.5"}`} aria-hidden />
    </button>
  );
}

function AudioUnavailable({ reason }: { reason: string }) {
  const text = `Audio unavailable: ${reason}`;
  return (
    <p className="truncate text-error" title={text}>
      {text}
    </p>
  );
}
