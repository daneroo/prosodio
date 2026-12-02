import { dirname } from "node:path";
import { config, transcriptionDefaults } from "../config.ts";
import type { ProgressSink } from "../progress.ts";
import { createRunWorkDir, runWhisper } from "../runners.ts";
import type { CatalogBook } from "./catalog.ts";

export function createBookRunner(
  workDirRoot = config.workDir,
  run = runWhisper,
) {
  return async (
    book: Pick<CatalogBook, "audioPath" | "transcriptPath">,
    onProgress: ProgressSink,
  ) => {
    await run(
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
      { onProgress },
    );
  };
}
