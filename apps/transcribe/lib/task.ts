/**
 * Task execution and monitoring module.
 *
 * ARCHITECTURE:
 *
 * Task is pure data (discriminated union on `kind`).
 * executeTask(task, reporter) pattern-matches on kind, runs the work,
 * returns a NEW task with elapsedMs filled (immutable).
 *
 * Process layer (internal):
 *   runTask(config) spawns a child process, streams stdout/stderr to logs,
 *   emits events to a TaskMonitor, returns RunTaskResult.
 *
 * TaskMonitor
 *   - Receives events from multiple tasks (one lifecycle at a time)
 *   - Lifecycle: start → line* → done|error
 *   - Parses lines, updates state, renders output
 *   - Resets state on each "start" event
 *
 * Event flow:
 *   [start label="to-wav"]
 *     [line stream="stderr" line="size=...time=00:10:00..."]
 *   [done]
 *   [start label="transcribe"]
 *     [line stream="stderr" line="progress = 50%"]
 *   [done]
 *
 * Pre-configured monitors:
 *   - createAudioConversionMonitor: ffmpeg progress (stderr)
 *   - createWhisperCppMonitor: transcription progress (stderr)
 */

import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { publishFile } from "./publication.ts";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { type ProgressReporter } from "./progress.ts";
import {
  parseRaw,
  parseTranscription,
  type ProvenanceTranscription,
  type VttTranscription,
} from "@prosodio/vtt";
import { writeVttTranscription } from "./vtt-writer.ts";
import { getAudioFileDuration } from "./audio.ts";

// ============================================================================
// Process Layer (internal)
// ============================================================================

/**
 * Configuration for a single task (command execution).
 */
export interface TaskConfig {
  label: string;
  command: string;
  stdin?: "inherit" | "ignore";
  args: string[];
  stdoutLogPath: string;
  stderrLogPath: string;
  /** Monitor to receive events from this task */
  monitor: TaskMonitor;
}

/**
 * Result of task execution (process-level).
 */
export interface RunTaskResult {
  code: number;
  elapsedMs: number;
}

/**
 * Events emitted during task execution.
 * Lifecycle: start → line* → done|error
 */
export interface TaskEvent {
  type: "start" | "line" | "done" | "error";
  /** Present on "start" event - the task label */
  label?: string;
  /** Present on "line" event - which stream the line came from */
  stream?: "stdout" | "stderr";
  /** Present on "line" event - the raw line text */
  line?: string;
  /** Present on "done" event - the process-level result */
  result?: RunTaskResult;
  /** Present on "error" event */
  error?: Error;
}

/**
 * Receives events from task execution.
 * One monitor can receive events from multiple sequential tasks.
 *
 * All lines from both stdout and stderr are emitted as events.
 * Monitors decide which stream(s) to observe and what regex to apply.
 * Use event.stream to distinguish between stdout and stderr.
 */
export interface TaskMonitor {
  onEvent(event: TaskEvent): void;
}

// ============================================================================
// Task (pure data, discriminated union)
// ============================================================================

export type TaskKind = "to-wav" | "transcribe";

interface TaskBase {
  kind: TaskKind;
  label: string;
  description: string;
  /** Absent before execution; present on the new task returned by executeTask() */
  elapsedMs?: number;
}

export interface ToWavTask extends TaskBase {
  kind: "to-wav";
  inputPath: string;
  outputPath: string;
  startSec: number;
  durationSec: number;
  cachePath: string;
  cache: boolean;
  logPrefix: string;
}

export interface TranscribeTask extends TaskBase {
  kind: "transcribe";
  wavPath: string;
  outputPrefix: string; // whisper outputs to ${outputPrefix}.vtt
  vttPath: string;
  model: string; // Short name (e.g., "tiny.en")
  modelPath: string; // Full path to model file
  threads: number;
  durationSec: number; // Input sentinel: 0 = transcribe full WAV (no --duration arg).
  // Returned TranscribeTask always has the actual measured duration.
  wordTimestamps: boolean;
  cachePath: string;
  cache: boolean;
}

export type Task = ToWavTask | TranscribeTask;

// ============================================================================
// executeTask: pattern match on kind, return new Task with elapsedMs
// ============================================================================

interface TaskProgress {
  durationSec: number;
  onPercent(percent: number): void;
}

/**
 * Execute a task. Returns a new Task with elapsedMs set.
 * The input task is never modified.
 * Throws on failure (non-zero exit code).
 */
export async function executeTask(
  task: Task,
  reporter: ProgressReporter,
  progress?: TaskProgress,
  signal?: AbortSignal,
): Promise<Task> {
  signal?.throwIfAborted();
  switch (task.kind) {
    case "to-wav":
      return executeToWav(task, reporter, progress, signal);
    case "transcribe":
      return executeTranscribe(task, reporter, progress, signal);
  }
}

// A cancellable copy can stop partway through a multi-GB WAV.
async function copyArtifact(
  source: string,
  destination: string,
  signal?: AbortSignal,
) {
  if (signal) {
    signal.throwIfAborted();
    await pipeline(createReadStream(source), createWriteStream(destination), {
      signal,
    });
  } else {
    await Bun.write(destination, Bun.file(source));
  }
}

async function executeToWav(
  task: ToWavTask,
  reporter: ProgressReporter,
  progress?: TaskProgress,
  signal?: AbortSignal,
): Promise<ToWavTask> {
  const start = Date.now();

  // Check cache first (if enabled)
  if (task.cache) {
    const cacheFile = Bun.file(task.cachePath);
    if (await cacheFile.exists()) {
      await copyArtifact(task.cachePath, task.outputPath, signal);
      return { ...task, elapsedMs: Date.now() - start };
    }
  }

  // Cache miss (or caching disabled) - run ffmpeg
  const monitor = createAudioConversionMonitor(reporter, progress);
  const config: TaskConfig = {
    label: task.label,
    stdin: progress ? "ignore" : "inherit",
    command: "ffmpeg",
    args: [
      "-y",
      "-hide_banner",
      "-loglevel",
      "info",
      "-i",
      task.inputPath,
      "-ss",
      String(task.startSec),
      ...(task.durationSec > 0 ? ["-t", String(task.durationSec)] : []),
      "-acodec",
      "pcm_s16le",
      "-ar",
      "16000",
      "-ac",
      "1",
      task.outputPath,
    ],
    stdoutLogPath: `${task.logPrefix}.stdout.log`,
    stderrLogPath: `${task.logPrefix}.stderr.log`,
    monitor,
  };

  const result = await runTask(config, signal);
  if (result.code !== 0) {
    throw Object.assign(
      new Error(`ffmpeg failed with exit code ${result.code}`),
      {
        logPath: config.stderrLogPath,
      },
    );
  }

  // Cache the result (if enabled)
  if (task.cache) {
    await publishFile(
      task.cachePath,
      (temporary) => copyArtifact(task.outputPath, temporary, signal),
      signal,
    );
  }

  return { ...task, elapsedMs: Date.now() - start };
}

async function executeTranscribe(
  task: TranscribeTask,
  reporter: ProgressReporter,
  progress?: TaskProgress,
  signal?: AbortSignal,
): Promise<TranscribeTask> {
  const start = Date.now();

  // Check cache first (if enabled) — validate with parseTranscription
  if (task.cache) {
    const cacheFile = Bun.file(task.cachePath);
    if (await cacheFile.exists()) {
      const content = await cacheFile.text();
      const { warnings } = parseTranscription(content);
      if (warnings.length > 0) {
        throw new Error(
          `Cached VTT is invalid: ${task.cachePath}\n${warnings.join("\n")}`,
        );
      }
      await Bun.write(task.vttPath, content);
      return { ...task, elapsedMs: Date.now() - start };
    }
  }

  // Cache miss (or caching disabled) - run whisper-cli
  const durationMs = task.durationSec * 1000;
  const durationArgs =
    task.durationSec > 0 ? ["--duration", String(durationMs)] : [];
  const wordTimestampArgs = task.wordTimestamps
    ? ["--max-len", "1", "--split-on-word"]
    : [];

  const monitor = createWhisperCppMonitor(reporter, progress?.onPercent);
  const config: TaskConfig = {
    label: task.label,
    stdin: progress ? "ignore" : "inherit",
    command: "whisper-cli",
    args: [
      "--file",
      task.wavPath,
      "--model",
      task.modelPath,
      "--output-file",
      task.outputPrefix,
      "--output-vtt",
      "--print-progress",
      "--threads",
      String(task.threads),
      ...durationArgs,
      ...wordTimestampArgs,
    ],
    stdoutLogPath: `${task.outputPrefix}.stdout.log`,
    stderrLogPath: `${task.outputPrefix}.stderr.log`,
    monitor,
  };

  const result = await runTask(config, signal);
  if (result.code !== 0) {
    throw Object.assign(
      new Error(`whisper-cli failed with exit code ${result.code}`),
      {
        logPath: config.stderrLogPath,
      },
    );
  }

  // Read raw whisper output and rewrite as typed VttTranscription
  const elapsedMs = Date.now() - start;
  const rawContent = await Bun.file(task.vttPath).text();
  const { value: raw } = parseRaw(rawContent);
  // Always resolve actual duration: use explicit value or measure the WAV.
  // Returned TranscribeTask, as well as the VTT file (and cache), will
  // unconditionally have durationSec set going forward.
  const durationSec =
    task.durationSec > 0
      ? task.durationSec
      : await getAudioFileDuration(
          task.wavPath,
          progress ? `${task.outputPrefix}-ffprobe.stderr.log` : undefined,
          signal,
        );
  const provenance: ProvenanceTranscription = {
    input: basename(task.wavPath),
    model: task.model,
    wordTimestamps: task.wordTimestamps,
    elapsedMs,
    generated: new Date().toISOString(),
    durationSec,
  };
  const transcription: VttTranscription = { provenance, cues: raw.cues };
  await writeVttTranscription(task.vttPath, transcription);

  // Cache the result (if enabled) — provenance is now baked in
  if (task.cache) {
    await publishFile(
      task.cachePath,
      (temporary) => copyArtifact(task.vttPath, temporary, signal),
      signal,
    );
  }

  // Returned TranscribeTask, as well as vtt file (and cache), will
  // unconditionally have the durationSec field.
  return { ...task, elapsedMs, durationSec };
}

// ============================================================================
// Core Process Runner
// ============================================================================

/**
 * Run a task, emitting events to its monitor.
 *
 * All lines from both stdout and stderr are emitted as "line" events.
 * The monitor decides which lines to act on based on event.stream and its own regex.
 */
export async function runTask(
  config: TaskConfig,
  signal?: AbortSignal,
): Promise<RunTaskResult> {
  signal?.throwIfAborted();
  const start = Date.now();
  const monitor = config.monitor;

  // Emit start event
  monitor.onEvent({ type: "start", label: config.label });

  // Open log files for streaming
  const stdoutLog = createWriteStream(config.stdoutLogPath);
  const stderrLog = createWriteStream(config.stderrLogPath);

  return new Promise((resolve, reject) => {
    const proc = spawn(config.command, config.args, {
      stdio: [config.stdin ?? "inherit", "pipe", "pipe"],
    });

    const interrupt = () => proc.kill("SIGKILL");
    signal?.addEventListener("abort", interrupt, { once: true });

    // readline handles CR progress, split UTF-8 chunks and the final unterminated line.
    for (const stream of ["stdout", "stderr"] as const) {
      const input = proc[stream];
      const log = stream === "stdout" ? stdoutLog : stderrLog;
      input.on("data", (chunk) => log.write(chunk));
      createInterface({ input, terminal: false, crlfDelay: Infinity }).on(
        "line",
        (line) => {
          if (line.trim()) monitor.onEvent({ type: "line", stream, line });
        },
      );
    }

    proc.on("error", (error: Error) => {
      monitor.onEvent({ type: "error", error });
      stdoutLog.end();
      stderrLog.end();
      reject(error);
    });

    proc.on("close", (code, killedBy) => {
      signal?.removeEventListener("abort", interrupt);
      const elapsedMs = Date.now() - start;
      const result: RunTaskResult = { code: code ?? -1, elapsedMs };
      const closeError = killedBy
        ? new Error(`${config.command} interrupted by ${killedBy}`)
        : code === 0
          ? undefined
          : new Error(
              `Task "${config.label}" failed with exit code ${code}: ${config.command} ${config.args.join(
                " ",
              )}`,
            );

      if (killedBy && closeError)
        monitor.onEvent({ type: "error", error: closeError });
      else monitor.onEvent({ type: "done", result });

      // Wait for write streams to finish
      let pending = 2;
      const finish = () => {
        pending--;
        if (pending === 0) {
          if (signal?.aborted || closeError) {
            reject(signal?.aborted ? signal.reason : closeError);
            return;
          }
          resolve(result);
        }
      };
      stdoutLog.end(finish);
      stderrLog.end(finish);
    });
  });
}

// ============================================================================
// Monitor Factories
// ============================================================================

/**
 * Creates a base console monitor that prints raw matching lines.
 */
export function createConsoleMonitor(reporter: ProgressReporter): TaskMonitor {
  let currentTaskLabel = "";

  return {
    onEvent(event: TaskEvent): void {
      renderConsoleEvent(reporter, event, () => {
        if (event.type === "start") currentTaskLabel = event.label ?? "";
        return currentTaskLabel;
      });
    },
  };
}

/**
 * Quiet monitor - only shows start/done, ignores line output.
 */
export function createQuietMonitor(reporter: ProgressReporter): TaskMonitor {
  let currentTaskLabel = "";

  return {
    onEvent(event: TaskEvent): void {
      if (event.type === "line") return;
      renderConsoleEvent(reporter, event, () => {
        if (event.type === "start") currentTaskLabel = event.label ?? "";
        return currentTaskLabel;
      });
    },
  };
}

function renderConsoleEvent(
  reporter: ProgressReporter,
  event: TaskEvent,
  getTaskLabel: () => string,
) {
  const taskLabel = getTaskLabel();
  switch (event.type) {
    case "start":
      reporter.update(event.label ?? "", "starting...");
      break;
    case "line":
      reporter.update(taskLabel, event.line ?? "");
      break;
    case "done": {
      const secs = Math.round((event.result?.elapsedMs ?? 0) / 1000);
      reporter.update(taskLabel, `done (${secs}s)`);
      break;
    }
    case "error":
      reporter.update(taskLabel, `error: ${event.error}`);
      break;
  }
}

/**
 * Monitor for FFmpeg audio format conversion.
 * Observes stderr only (FFmpeg writes progress to stderr).
 */
export function createAudioConversionMonitor(
  reporter: ProgressReporter,
  progress?: TaskProgress,
): TaskMonitor {
  let currentTaskLabel = "";
  const regex = /size=\s*(\d+.*time=(\d+):(\d+):([\d.]+))/;

  return {
    onEvent(event: TaskEvent): void {
      if (event.type !== "line") {
        renderConsoleEvent(reporter, event, () => {
          if (event.type === "start") currentTaskLabel = event.label ?? "";
          return currentTaskLabel;
        });
        return;
      }

      if (event.stream === "stderr" && event.line) {
        const m = event.line.match(regex);
        if (m) {
          reporter.update(currentTaskLabel, m[1]!);
          if (progress) {
            const seconds =
              Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
            progress.onPercent(
              Math.min(100, Math.round((seconds / progress.durationSec) * 100)),
            );
          }
        }
      }
    },
  };
}

/**
 * Monitor for whisper-cpp.
 * Observes stderr only (whisper-cpp writes progress to stderr).
 */
export function createWhisperCppMonitor(
  reporter: ProgressReporter,
  onPercent?: (percent: number) => void,
): TaskMonitor {
  let currentTaskLabel = "";
  const regex = /progress\s*=\s*(\d+%)/;

  return {
    onEvent(event: TaskEvent): void {
      if (event.type !== "line") {
        renderConsoleEvent(reporter, event, () => {
          if (event.type === "start") currentTaskLabel = event.label ?? "";
          return currentTaskLabel;
        });
        return;
      }

      if (event.stream === "stderr" && event.line) {
        const m = event.line.match(regex);
        if (m) {
          reporter.update(currentTaskLabel, m[1]!);
          onPercent?.(parseInt(m[1]!, 10));
        }
      }
    },
  };
}
