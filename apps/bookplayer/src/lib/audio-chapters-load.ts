/**
 * Audio chapters hook: the open book's audio chapters, for the playback times
 * of both player modes. Asked for once the player is on screen, so the page
 * never waits for them.
 */

import type { AudioChapterStart } from "@prosodio/corpus";
import { useEffect, useState } from "react";

import { fetchAudioChapters } from "#/server/library";

export type AudioChaptersRequest = (options: {
  data: string;
  signal?: AbortSignal;
}) => Promise<Array<AudioChapterStart>>;

/** null until known; empty after a failed read. */
export function useAudioChapters(
  bookId: string,
  request: AudioChaptersRequest = fetchAudioChapters,
): Array<AudioChapterStart> | null {
  // Kept with their book, so another book's are never returned.
  const [loaded, setLoaded] = useState<{
    bookId: string;
    chapters: Array<AudioChapterStart>;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void request({ data: bookId, signal: controller.signal })
      .catch(() => [])
      .then((chapters) => {
        if (!controller.signal.aborted) setLoaded({ bookId, chapters });
      });
    return () => controller.abort();
  }, [bookId, request]);

  return loaded?.bookId === bookId ? loaded.chapters : null;
}
