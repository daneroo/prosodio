/**
 * An audiobook file's own chapter marks. Read for one book, on demand: they
 * are no part of the library scan or of a book's record (see
 * docs/corpora/metadata.md). A failed read gives no chapters, never an error.
 */

import { execFile } from "node:child_process";

/** An audio chapter runs to the start of the next one, the last to the end of
 *  the audiobook. */
export interface AudioChapterStart {
  /** Audio seconds. */
  startSec: number;
}

const FFPROBE_TIMEOUT_MS = 10_000;

/** In order; empty for a file without chapters. */
export function readAudioChapters(
  filePath: string,
): Promise<Array<AudioChapterStart>> {
  return new Promise((resolve) => {
    execFile(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_entries",
        "chapter=start_time",
        filePath,
      ],
      { timeout: FFPROBE_TIMEOUT_MS },
      (error, stdout) => resolve(error ? [] : parseAudioChapters(stdout)),
    );
  });
}

/** One unreadable start gives no chapters at all: without it, the chapter
 *  before would seem to run on. */
export function parseAudioChapters(
  ffprobeJson: string,
): Array<AudioChapterStart> {
  try {
    const { chapters } = JSON.parse(ffprobeJson) as {
      chapters: Array<{ start_time: string }>;
    };
    const starts = chapters.map((chapter) => ({
      startSec: Number.parseFloat(chapter.start_time),
    }));
    return starts.every(({ startSec }) => Number.isFinite(startSec))
      ? starts.sort((a, b) => a.startSec - b.startSec)
      : [];
  } catch {
    return [];
  }
}
