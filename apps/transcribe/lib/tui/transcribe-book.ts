/**
 * Book transcription: the only TUI module that touches the transcribe engine
 * (spec #86). It transcribes one book with the CLI's defaults through
 * `runWhisper`, and turns the engine's advisory progress text into a step and
 * a percent.
 */

import { dirname } from "node:path";

import { getAudioFileDuration } from "../audio.ts";
import { config } from "../config.ts";
import { RUN_DEFAULTS } from "../defaults.ts";
import { chooseDestination, type CorporaConfig } from "../destination.ts";
import type { ProgressReporter } from "../progress.ts";
import { createRunWorkDir, type RunConfig, runWhisper } from "../runners.ts";
import { type Book, type Transcript, transcriptOf } from "./library.ts";

export type Step = "to-wav" | "transcribe";

/** A book's progress: its step, and the step's percent when known. */
export interface Progress {
  step: Step;
  percent: number | null;
}

/** A successful run: what auto-clean needs to remove it, and the written
 * transcript's values for the Transcribed view. */
export interface BookRun {
  /** The run's transcription work folder. */
  workDir: string;
  /** The transcript written. */
  outputPath: string;
  /** The book's WAVs in the transcription cache. */
  wavCachePaths: string[];
  /** From the written transcript's provenance, dated now when it has none. */
  transcript: Transcript;
}

/** A failed run, with the transcription work folder kept for its logs. */
export class BookRunError extends Error {
  constructor(
    readonly workDir: string,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

export type TranscribeBook = (
  book: Book,
  opts: { onProgress(p: Progress): void; signal: AbortSignal },
) => Promise<BookRun>;

/** Transcribe one book as the CLI would with its defaults, writing its
 * transcript where the CLI would: the folder the library scans for VTTs.
 * Rejects before it starts when the book may not be written there (it got a
 * transcript while it was queued); with a BookRunError when the run fails; or
 * with the abort's error when `signal` aborts. */
export const createTranscribeBook =
  (corpora: CorporaConfig): TranscribeBook =>
  async (book, { onProgress, signal }) => {
    const destination = chooseDestination(
      { input: book.path, durationSec: 0, overwrite: false },
      corpora,
    );
    if ("refused" in destination) throw new Error(destination.refused);
    const runWorkDir = createRunWorkDir({
      workDirRoot: config.workDir,
      inputPath: book.path,
    });
    const runConfig: RunConfig = {
      input: destination.input,
      modelShortName: RUN_DEFAULTS.model,
      threads: RUN_DEFAULTS.threads,
      durationSec: 0,
      outputDir: destination.dir,
      runWorkDir,
      verbosity: 0,
      dryRun: false,
      wordTimestamps: false,
      cache: RUN_DEFAULTS.cache,
      segmentSec: 0,
    };
    // The engine measures the book first; ffmpeg's progress reads against it.
    let durationSec: number | null = null;
    try {
      const result = await runWhisper(runConfig, {
        reporter: progressReporter(onProgress, () => durationSec),
        signal,
        getAudioDurationSec: async (path) => {
          const sec = await getAudioFileDuration(path);
          durationSec = sec > 0 ? sec : null;
          return sec;
        },
      });
      const wavs = result.tasks.filter((t) => t.kind === "to-wav");
      return {
        // runWhisper may move the run to a fresh timestamp; its files tell.
        workDir: wavs[0] ? dirname(wavs[0].outputPath) : runWorkDir,
        outputPath: result.outputPath,
        wavCachePaths: wavs.map((t) => t.cachePath),
        transcript: transcriptOf(
          result.vttResult?.value.provenance ?? null,
          Date.now(),
        ),
      };
    } catch (error) {
      if (signal.aborted) throw error;
      throw new BookRunError(runWorkDir, error);
    }
  };

/** A reporter that passes on the progress it can read, when it changes. */
export function progressReporter(
  onProgress: (p: Progress) => void,
  durationSec: () => number | null,
): ProgressReporter {
  let current: Progress | null = null;
  return {
    update(label, status) {
      const next = readProgress(current, label, status, durationSec());
      if (
        next &&
        (next.step !== current?.step || next.percent !== current?.percent)
      ) {
        current = next;
        onProgress(next);
      }
    },
    finish() {},
  };
}

/**
 * The progress after one reporter update. The task label names the step
 * (`to-wav[…]`, `transcribe[…]`). The status gives the percent: whisper's
 * `NN%`, ffmpeg's `time=` against the book's duration, 0 when a task starts
 * and 100 when it is done. A status it cannot read leaves the percent as it
 * was (unknown on a new step).
 */
export function readProgress(
  prev: Progress | null,
  label: string,
  status: string,
  durationSec: number | null,
): Progress | null {
  const step: Step | undefined = label.startsWith("to-wav")
    ? "to-wav"
    : label.startsWith("transcribe")
      ? "transcribe"
      : prev?.step;
  if (!step) return prev;
  const percent = readPercent(status, durationSec);
  if (percent !== undefined) return { step, percent };
  return step === prev?.step ? prev : { step, percent: null };
}

/** The percent in a status, or undefined when it has none. */
function readPercent(
  status: string,
  durationSec: number | null,
): number | null | undefined {
  const whisper = status.match(/^\s*(\d{1,3})%\s*$/);
  if (whisper) return Math.min(100, Number(whisper[1]));
  const ffmpeg = status.match(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (ffmpeg) {
    if (!durationSec) return undefined;
    const [, h, m, s] = ffmpeg.map(Number) as [number, number, number, number];
    const sec = h * 3600 + m * 60 + s;
    return Math.min(100, Math.floor((sec / durationSec) * 100));
  }
  if (status === "starting...") return 0;
  if (/^done \(\d+s\)$/.test(status)) return 100;
  return undefined;
}
