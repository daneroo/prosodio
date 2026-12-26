/**
 * Local player (local mode): Bookplayer's own audio. Owns the audio element,
 * Space play/pause (via useAudioTransport) and the bottom bar (the audio
 * control panel, PlayerDock), and feeds the audio position and skip into the
 * shared PlayerView, which owns the transcript panel and the arrow keys.
 */
import { PlayerDock } from "#/components/PlayerDock";
import { PlayerView } from "#/components/PlayerView";
import { PlayerSettings } from "#/components/settings/PlayerSettings";
import { useAudioTransport } from "#/lib/audio-transport";
import type { BookRow } from "#/server/library";

export function LocalPlayer({ book }: { book: BookRow }) {
  const audio = useAudioTransport(book.id);

  return (
    <PlayerView
      book={book}
      audioPosition={audio.currentTime}
      onSeek={audio.seek}
      onSkip={audio.skip}
      settings={<PlayerSettings book={book} />}
      bottomBar={
        <>
          <audio
            ref={audio.ref}
            src={`/api/audio/${book.id}`}
            preload="metadata"
          />
          <PlayerDock
            bookId={book.id}
            title={book.title}
            author={book.author}
            hasEpub={book.hasEpub}
            hasVtt={book.hasVtt}
            playing={audio.playing}
            currentTime={audio.currentTime}
            duration={audio.duration}
            speed={audio.speed}
            volume={audio.volume}
            audioError={audio.error}
            onTogglePlay={audio.togglePlay}
            onSeek={audio.seek}
            onSkip={audio.skip}
            onCycleSpeed={audio.cycleSpeed}
            onVolume={audio.setVolume}
          />
        </>
      }
    />
  );
}
