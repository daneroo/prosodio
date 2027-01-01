import { basename } from "node:path";
import process from "node:process";

import yargs from "yargs";

import { config as paths } from "./lib/config.ts";
import { RUN_DEFAULTS } from "./lib/defaults.ts";
import { chooseDestination } from "./lib/destination.ts";
import { parseDuration } from "./lib/duration.ts";
import { preflightCheck } from "./lib/preflight.ts";
import { createProgressReporter } from "./lib/progress.ts";
import {
  createRunWorkDir,
  getRequiredCommands,
  languageFor,
  MODEL_SHORT_NAMES,
  type RunConfig,
  type RunResult,
  runWhisper,
} from "./lib/runners.ts";

// Configuration defaults
const DEFAULT_MODEL = RUN_DEFAULTS.model;
const DEFAULT_WORKDIR_ROOT = paths.workDir;
const DEFAULT_THREADS = RUN_DEFAULTS.threads;
const DEFAULT_DURATION = "0s";
const DEFAULT_ITERATIONS = 1;

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `Unknown error: ${String(error)}`;
    console.error(`Error: ${message}`);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some((a) => a === "--tui" || a.startsWith("--tui="))) {
    return tui(args);
  }

  const argv = await yargs(args)
    .option("input", {
      alias: "i",
      type: "string",
      demandOption: true,
      describe: "Path to the audio file to transcribe",
    })
    .option("model", {
      alias: "m",
      type: "string",
      default: DEFAULT_MODEL,
      describe: "Model short name",
      choices: MODEL_SHORT_NAMES,
    })
    .option("language", {
      alias: "l",
      type: "string",
      describe:
        "Spoken language code (e.g., it); multilingual models default to auto",
    })
    .option("iterations", {
      type: "number",
      default: DEFAULT_ITERATIONS,
      describe: "Number of iterations for each test",
    })
    .option("threads", {
      type: "number",
      default: DEFAULT_THREADS,
      describe: "Number of threads for whisper-cpp",
    })
    .option("duration", {
      alias: "d",
      type: "string",
      default: DEFAULT_DURATION,
      describe:
        "Duration to transcribe (e.g., 25m, 1500s; use 0s for entire file)",
      coerce: (val: string) => parseCliDurationWithUnit(val, "duration"),
    })
    .option("output", {
      alias: "o",
      type: "string",
      describe:
        "Output directory for results (default: the transcriptions folder of the input's corpus, for full runs of its audiobooks)",
    })
    .option("overwrite", {
      type: "boolean",
      default: false,
      describe: "Replace the audiobook's transcript, if it has one",
    })
    .option("dry-run", {
      alias: "n",
      type: "boolean",
      default: false,
      describe: "Show commands without executing",
    })
    .option("json", {
      type: "boolean",
      default: false,
      describe: "Output result as JSON instead of pretty summary",
    })
    .option("word-timestamps", {
      type: "boolean",
      default: false,
      describe: "Enable word-level timestamps",
    })
    .option("cache", {
      type: "boolean",
      default: RUN_DEFAULTS.cache,
      describe: "Enable WAV and VTT caching (use --no-cache to disable)",
    })
    .option("tag", {
      alias: "t",
      type: "string",
      describe:
        "Tag appended to output filename (e.g., 'kit-tiny' → input.kit-tiny.vtt)",
    })
    .option("segment", {
      alias: "S",
      type: "string",
      describe:
        "Segment duration for long files (e.g., 1h, 30m). Must be <= 37h.",
      coerce: (val: string) => {
        const secs = parseCliDurationWithUnit(val, "segment");
        const maxSecs = 37 * 3600;
        if (secs > maxSecs) {
          throw new Error(`Segment duration must be <= 37h, got ${val}`);
        }
        return secs;
      },
    })
    .option("tui", {
      type: "boolean",
      describe: "Open the terminal app on the library (takes no other option)",
    })
    .count("verbose")
    .alias("v", "verbose")
    .help()
    .alias("h", "help")
    .strict()
    .parseAsync();

  const {
    input,
    model,
    language,
    iterations,
    threads,
    duration,
    output,
    overwrite,
    tag,
    segment,
    "dry-run": dryRun,
    json,
    "word-timestamps": wordTimestamps,
    cache,
    verbose: verbosity,
  } = argv;

  // Refused before anything else runs, whatever is installed
  const destination = chooseDestination(
    { input, output, durationSec: duration, tag, overwrite },
    { repoRoot: paths.repoRoot, env: process.env },
  );
  if ("refused" in destination) throw new Error(destination.refused);

  // Create per-run work directory (depends on: input, tag)
  const runWorkDir = createRunWorkDir({
    workDirRoot: DEFAULT_WORKDIR_ROOT,
    inputPath: destination.input,
    tag,
  });

  // Configuration for runner (iterations handled in main)
  const config: RunConfig = {
    input: destination.input,
    modelShortName: model,
    language: languageFor(model, language),
    threads,
    durationSec: duration,
    outputDir: destination.dir,
    runWorkDir,
    tag,
    verbosity,
    dryRun,
    wordTimestamps,
    cache,
    segmentSec: segment ?? 0,
  };

  // Preflight check
  const requiredCommands = getRequiredCommands();

  const { missing } = preflightCheck(requiredCommands);

  if (missing.length > 0) {
    console.error(`Error: Required commands not found: ${missing.join(", ")}`);
    process.exit(1);
  }

  // Progress goes to stderr; results go to stdout below.
  const reporter = createProgressReporter({
    inputBasename: basename(config.input),
    modelShortName: config.modelShortName,
  });

  // Iteration loop
  const results: RunResult[] = [];
  for (let i = 1; i <= iterations; i++) {
    const result = await runWhisper(config, { reporter });
    results.push(result);

    // Output to STDOUT
    if (json) {
      console.log(JSON.stringify(result));
    } else {
      const label =
        iterations > 1 ? `Iteration ${i}/${iterations}:` : "Result:";
      console.log(`\n${label}`);

      // Derive timing from VTT composition provenance
      const provenance = result.vttResult?.value.provenance;
      const audioDur = provenance?.durationSec ?? 0;
      const elapsedMs = provenance?.elapsedMs ?? 0;

      console.log(
        `  Transcribed: ${audioDur.toFixed(2)}s audio in ${(elapsedMs / 1000).toFixed(2)}s`,
      );
      if (dryRun) {
        if (elapsedMs > 0) {
          console.log(
            `  Estimated: ~${Math.round(elapsedMs / 1000)}s (from cached transcriptions)`,
          );
        } else {
          console.log("  Estimated: unknown (no cached transcriptions)");
        }
      } else {
        const elapsedSec = Math.round(elapsedMs / 1000);
        const speedup =
          elapsedMs > 0 ? (audioDur / (elapsedMs / 1000)).toFixed(1) : "0";
        console.log(`  Elapsed:   ${elapsedSec}s`);
        console.log(`  Speedup:   ${speedup}x`);
      }
      console.log(`  Output:    ${result.outputPath}`);
      console.log(`  VTT Dur:   ${audioDur > 0 ? `${audioDur}s` : "none"}`);

      // Detailed task breakdown
      console.log("  Tasks:");
      for (const task of result.tasks) {
        let timePart: string;
        if (task.elapsedMs != null) {
          const secs = Math.round(task.elapsedMs / 1000);
          timePart = dryRun ? ` (~${secs}s cached)` : ` (${secs}s)`;
        } else {
          timePart = " (dry-run)";
        }
        console.log(`    - ${task.label}: ${task.description}${timePart}`);
      }
    }
  }
}

/** `--tui`: exclusive of every other option, after the preflight check. */
async function tui(args: string[]): Promise<void> {
  if (args.length !== 1 || args[0] !== "--tui") {
    throw new Error(`--tui takes no other option, got: ${args.join(" ")}`);
  }
  const { missing } = preflightCheck(getRequiredCommands());
  if (missing.length > 0) {
    throw new Error(`Required commands not found: ${missing.join(", ")}`);
  }
  // Loaded only here, so CLI runs never load OpenTUI.
  const { runTui } = await import("./lib/tui/main.tsx");
  await runTui();
}

function parseCliDurationWithUnit(
  value: string,
  optionName: "duration" | "segment",
): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    throw new Error(
      `--${optionName} requires an explicit unit. Did you mean "${trimmed}s"?`,
    );
  }
  return parseDuration(trimmed);
}
