import { describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createAudioConversionMonitor,
  createWhisperCppMonitor,
  type TaskMonitor,
} from "../task.ts";
import {
  createTranscribeBook,
  type Progress,
  progressReporter,
  readProgress,
} from "./transcribe-book.ts";

// Lines as ffmpeg and whisper-cli write them to stderr (from a real run's
// logs), fed through the engine's own monitors to the TUI's reporter.
const FFMPEG = {
  info: "  Duration: 05:34:09.86, start: 0.000000, bitrate: 68 kb/s",
  early:
    "size=   18432KiB time=00:09:54.38 bitrate= 254.0kbits/s speed=1.18e+03x elapsed=0:00:00.50    ",
  half: "size=  313278KiB time=02:47:04.93 bitrate= 256.0kbits/s speed=1.17e+03x elapsed=0:00:08.56    ",
  last: "size=  626557KiB time=05:34:09.85 bitrate= 256.0kbits/s speed=1.17e+03x elapsed=0:00:17.12    ",
  na: "size=       0KiB time=N/A bitrate=N/A speed=N/A",
};
const BOOK_SEC = 5 * 3600 + 34 * 60 + 9.86;
const WHISPER = (n: number) =>
  `whisper_print_progress_callback: progress = ${String(n).padStart(3)}%`;

function feed(durationSec: number | null) {
  const seen: Progress[] = [];
  const reporter = progressReporter(
    (p) => seen.push(p),
    () => durationSec,
  );
  const run = (monitor: TaskMonitor, label: string, lines: string[]) => {
    monitor.onEvent({ type: "start", label });
    for (const line of lines)
      monitor.onEvent({ type: "line", stream: "stderr", line });
    monitor.onEvent({ type: "done", result: { code: 0, elapsedMs: 17_000 } });
  };
  return {
    seen,
    ffmpeg: (lines: string[]) =>
      run(createAudioConversionMonitor(reporter), "to-wav[seg:1 of 1]", lines),
    whisper: (lines: string[]) =>
      run(createWhisperCppMonitor(reporter), "transcribe[seg:1 of 1]", lines),
  };
}

describe("book transcription progress", () => {
  test("ffmpeg's time= reads against the book's duration", () => {
    const f = feed(BOOK_SEC);
    f.ffmpeg([FFMPEG.info, FFMPEG.early, FFMPEG.half, FFMPEG.last]);
    expect(f.seen).toEqual([
      { step: "to-wav", percent: 0 },
      { step: "to-wav", percent: 2 },
      { step: "to-wav", percent: 50 },
      { step: "to-wav", percent: 99 },
      { step: "to-wav", percent: 100 },
    ]);
  });

  test("whisper's NN% is the percent; repeats are not passed on", () => {
    const f = feed(BOOK_SEC);
    f.whisper([
      WHISPER(5),
      WHISPER(5),
      "whisper_full: other noise",
      WHISPER(10),
    ]);
    f.whisper([]);
    expect(f.seen).toEqual([
      { step: "transcribe", percent: 0 },
      { step: "transcribe", percent: 5 },
      { step: "transcribe", percent: 10 },
      { step: "transcribe", percent: 100 },
      { step: "transcribe", percent: 0 },
      { step: "transcribe", percent: 100 },
    ]);
  });

  test("a whole run: to-wav, then transcribe", () => {
    const f = feed(BOOK_SEC);
    f.ffmpeg([FFMPEG.half]);
    f.whisper([WHISPER(45)]);
    expect(f.seen.map((p) => `${p.step} ${p.percent}`)).toEqual([
      "to-wav 0",
      "to-wav 50",
      "to-wav 100",
      "transcribe 0",
      "transcribe 45",
      "transcribe 100",
    ]);
  });

  test("ffmpeg's time= without a known duration leaves the percent unchanged", () => {
    const f = feed(null);
    f.ffmpeg([FFMPEG.early, FFMPEG.half]);
    expect(f.seen).toEqual([
      { step: "to-wav", percent: 0 },
      { step: "to-wav", percent: 100 },
    ]);
  });

  test("lines it cannot read leave progress unchanged", () => {
    const p: Progress = { step: "transcribe", percent: 45 };
    const t = "transcribe[seg:1 of 1]";
    expect(readProgress(p, t, "error: boom", BOOK_SEC)).toBe(p);
    expect(readProgress(p, t, "size=0KiB time=N/A", BOOK_SEC)).toBe(p);
    expect(readProgress(p, t, "", BOOK_SEC)).toBe(p);
    expect(readProgress(p, "", "50%", BOOK_SEC)).toEqual({
      step: "transcribe",
      percent: 50,
    });
    expect(readProgress(null, "", "50%", BOOK_SEC)).toBeNull();
    expect(readProgress(null, "elsewhere", "50%", BOOK_SEC)).toBeNull();
    // a new step with an unreadable line: the step, percent unknown
    expect(readProgress(p, "to-wav[seg:2 of 2]", "?", BOOK_SEC)).toEqual({
      step: "to-wav",
      percent: null,
    });
  });

  test("percents are whole and never pass 100", () => {
    const wav = "to-wav[seg:1 of 1]";
    expect(readProgress(null, wav, "1KiB time=00:00:59.99", 6000)).toEqual({
      step: "to-wav",
      percent: 0,
    });
    expect(readProgress(null, wav, "1KiB time=02:00:00.00", 3600)).toEqual({
      step: "to-wav",
      percent: 100,
    });
  });
});

test("a book that got a transcript while queued is refused, not replaced", async () => {
  const top = mkdtempSync(join(tmpdir(), "prosodio-transcribe-book-"));
  try {
    const AUDIOBOOKS_ROOT = join(top, "audiobooks");
    const VTT_DIR = join(top, "transcriptions");
    const path = join(AUDIOBOOKS_ROOT, "Book", "Book.m4b");
    mkdirSync(join(AUDIOBOOKS_ROOT, "Book"), { recursive: true });
    mkdirSync(VTT_DIR);
    writeFileSync(path, "audio");
    writeFileSync(join(VTT_DIR, "Book.vtt"), "original");

    const transcribeBook = createTranscribeBook({
      repoRoot: top,
      env: { AUDIOBOOKS_ROOT, VTT_DIR },
    });
    const progress: Progress[] = [];
    const run = transcribeBook(
      { name: "Book", path, mtimeMs: 0, sizeBytes: 5, hasEbook: false },
      {
        onProgress: (p) => progress.push(p),
        signal: new AbortController().signal,
      },
    );

    await expect(run).rejects.toThrow("already exists");
    expect(progress).toEqual([]);
    expect(readdirSync(VTT_DIR)).toEqual(["Book.vtt"]);
    expect(readFileSync(join(VTT_DIR, "Book.vtt"), "utf8")).toBe("original");
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
