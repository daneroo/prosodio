import { useCallback, useEffect, useRef, useState } from "react";

import { parseStoredRate, stepRate } from "#/lib/rate";

/**
 * Audio element lifecycle + transport commands + keyboard transport + position
 * persistence. Manages the hidden <audio> element: play/pause, seek, speed,
 * volume, resume from saved position, and Space for play/pause.
 * Consumed by LocalPlayer.
 */
export function useAudioTransport(bookId: string) {
  const ref = useRef<HTMLAudioElement>(null);
  const lastSaveRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number | null>(null);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolumeState] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;

    const savePos = () => {
      // Until the audio has loaded, its time is not where the book was left.
      if (audio.readyState < HTMLMediaElement.HAVE_METADATA) return;
      try {
        localStorage.setItem(audioPosKey(bookId), String(audio.currentTime));
      } catch {
        /* persistence is best-effort */
      }
    };

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      const now = Date.now();
      if (now - lastSaveRef.current > 2000) {
        savePos();
        lastSaveRef.current = now;
      }
    };
    const onLoadedMetadata = () => {
      setDuration(Number.isFinite(audio.duration) ? audio.duration : null);
      try {
        const saved = Number.parseFloat(
          localStorage.getItem(audioPosKey(bookId)) ?? "",
        );
        if (Number.isFinite(saved) && saved > 0 && saved < audio.duration) {
          audio.currentTime = saved;
        }
      } catch {
        /* resume is best-effort */
      }
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => {
      setPlaying(false);
      savePos();
    };
    const onError = () =>
      setError("file missing or unsupported — the reader still works");

    // Restore the global speed preference.
    try {
      const stored = parseStoredRate(localStorage.getItem(SPEED_KEY));
      applySpeed(audio, stored);
      setSpeed(stored);
    } catch {
      /* persistence is best-effort */
    }

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onPause);
    audio.addEventListener("error", onError);
    // The server-rendered element starts loading before this effect runs, so
    // either event may already have fired.
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) onLoadedMetadata();
    if (audio.error) onError();
    return () => {
      if (audio.currentTime > 0) savePos();
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onPause);
      audio.removeEventListener("error", onError);
    };
  }, [bookId]);

  const togglePlay = useCallback(() => {
    const audio = ref.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => {
        /* missing audio is reported by its error event */
      });
    } else audio.pause();
  }, []);

  const seek = useCallback((sec: number) => {
    const audio = ref.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, sec);
    setCurrentTime(audio.currentTime);
  }, []);

  const skip = useCallback((delta: number) => {
    const audio = ref.current;
    if (!audio) return;
    const max = Number.isFinite(audio.duration) ? audio.duration : Infinity;
    audio.currentTime = Math.min(Math.max(0, audio.currentTime + delta), max);
    setCurrentTime(audio.currentTime);
  }, []);

  const stepSpeed = (direction: 1 | -1) => {
    const next = stepRate(speed, direction);
    setSpeed(next);
    if (ref.current) applySpeed(ref.current, next);
    try {
      localStorage.setItem(SPEED_KEY, String(next));
    } catch {
      /* persistence is best-effort */
    }
  };

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (ref.current) ref.current.volume = v;
  }, []);

  // Keyboard transport: Space play/pause. The arrow keys' skips are decided
  // by the player rules (`resolveArrowKey`) and dispatched by the player
  // view, which knows whether the ebook panel has the keys.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [togglePlay]);

  return {
    ref,
    playing,
    currentTime,
    duration,
    speed,
    volume,
    error,
    togglePlay,
    seek,
    skip,
    stepSpeed,
    setVolume,
  };
}

/** defaultPlaybackRate too: loading a media resource resets playbackRate to
 *  it. */
function applySpeed(audio: HTMLAudioElement, speed: number): void {
  audio.defaultPlaybackRate = speed;
  audio.playbackRate = speed;
}

/** localStorage key for the playback speed. Global, not per-book: a
 *  listening preference belongs to the listener, not the book. */
const SPEED_KEY = "bookplayer:speed";

/** localStorage key for storing/resuming audio position by book. */
function audioPosKey(bookId: string): string {
  return `bookplayer:${bookId}:audio`;
}
