import { accessSync, constants, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config, transcriptionDefaults } from "../config.ts";
import { preflightCheck } from "../preflight.ts";
import type { ProgressSink } from "../progress.ts";
import {
  createRunWorkDir,
  getRequiredCommands,
  runWhisper,
} from "../runners.ts";
import type { CatalogBook } from "./catalog.ts";

export function checkBookRunner(transcriptDir: string): string | undefined {
  const { missing } = preflightCheck(getRequiredCommands());
  if (missing.length)
    return `Required commands not found: ${missing.join(", ")}`;

  try {
    mkdirSync(transcriptDir, { recursive: true });
    accessSync(transcriptDir, constants.W_OK | constants.X_OK);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return `Transcript directory is unavailable: ${reason}`;
  }
}

export function createBookRunner(
  workDirRoot = config.workDir,
  run = runWhisper,
) {
  return async (
    book: Pick<CatalogBook, "audioPath" | "transcriptPath">,
    onProgress: ProgressSink,
    signal?: AbortSignal,
  ) => {
    return run(
      {
        ...transcriptionDefaults,
        input: book.audioPath,
        outputDir: dirname(book.transcriptPath),
        runWorkDir: createRunWorkDir({
          workDirRoot,
          inputPath: book.audioPath,
        }),
        verbosity: 0,
        dryRun: false,
        quiet: true,
      },
      { onProgress, signal },
    );
  };
}
