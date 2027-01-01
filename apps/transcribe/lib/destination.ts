/**
 * Where a transcription run may write. Both the command line and the TUI ask
 * here before a run starts; nothing here transcribes or writes.
 *
 * Each corpus in @prosodio/config (`private`, `fixtures`) has a folder of
 * transcriptions: flat, `<m4b name>.vtt`, holding only finished transcripts of
 * whole audiobooks. The private one is copied to production. So the rules
 * belong to the folder, not to the run.
 *
 * Which folder:
 * - without `-o`, the input file's location picks the corpus, and the run
 *   writes to its transcriptions folder. An input outside every corpus needs
 *   `-o`.
 * - with `-o`, that folder. Its real path tells whether it is a corpus's.
 *
 * A corpus's transcriptions folder takes only:
 * 1. a run of the whole audiobook (no `--duration`),
 * 2. without a `--tag`,
 * 3. of an audiobook of that corpus,
 * 4. that has no transcript yet, unless `--overwrite` is given.
 * Any other folder takes anything.
 *
 * For now the model, the language and word timestamps are neither restricted
 * nor part of the filename (docs/file-layout.md, "What is in Reading/").
 */

import { existsSync, realpathSync } from "node:fs";
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";

import { resolveRoot, resolveRoots, type RootSet } from "@prosodio/config";

/** What the choice depends on. */
export interface RunRequest {
  /** The audio file to transcribe. */
  input: string;
  /** The folder given with `-o`, if any. */
  output?: string;
  /** How much to transcribe, in seconds; 0 for the whole file. */
  durationSec: number;
  tag?: string;
  /** Replace the book's transcript, if it has one. */
  overwrite: boolean;
}

/** What @prosodio/config finds the corpora from. */
export interface CorporaConfig {
  repoRoot: string;
  env: Record<string, string | undefined>;
}

/**
 * The folder to write to and the input to transcribe into it, or why the run
 * is refused. An audiobook of a corpus is given by its real path: its
 * transcript is named after the file itself, not after a link to it or another
 * spelling of its name.
 */
export type Destination = { dir: string; input: string } | { refused: string };

/** The VTT a run writes, for the rules below and for the run itself. */
export function outputPath(dir: string, input: string, tag?: string): string {
  const name = basename(input, extname(input));
  return join(dir, `${tag ? `${name}.${tag}` : name}.vtt`);
}

export function chooseDestination(
  { output: given, ...request }: RunRequest,
  corpora: CorporaConfig,
): Destination {
  const roots = resolveRoots(corpora.repoRoot, corpora.env);
  // Resolved once, so that the folder checked is the folder written to.
  const output = given === undefined ? undefined : resolve(given);
  const run = { ...request, output };
  const target =
    output === undefined
      ? roots.find((root) => isAudiobookOf(root, run.input))
      : roots.find((root) => contains(root.transcriptionsDir, output));

  if (!target) {
    return output === undefined
      ? {
          refused: `"${run.input}" is not an audiobook of any corpus; say where to write with -o.`,
        }
      : { dir: output, input: run.input };
  }
  const refused = missingFolder(target, corpora) ?? brokenRule(target, run);
  return refused === undefined
    ? { dir: target.transcriptionsDir, input: realPath(run.input) }
    : { refused };
}

/** The first rule of the corpus's transcriptions folder the run breaks. */
function brokenRule(root: RootSet, run: RunRequest): string | undefined {
  const { name, transcriptionsDir } = root;
  const elsewhere = "use -o with another folder";
  if (
    run.output !== undefined &&
    realPath(run.output) !== realPath(transcriptionsDir)
  )
    return `"${transcriptionsDir}" has no subfolders; ${elsewhere}.`;
  if (run.durationSec > 0)
    return `a partial run (--duration) is not a transcript of the ${name} corpus; ${elsewhere}.`;
  if (run.tag)
    return `a tagged run (--tag) is not a transcript of the ${name} corpus; ${elsewhere}.`;
  if (!isAudiobookOf(root, run.input))
    return `"${run.input}" is not an audiobook of the ${name} corpus; ${elsewhere}.`;
  const transcript = outputPath(transcriptionsDir, realPath(run.input));
  if (existsSync(transcript) && !run.overwrite)
    return `"${transcript}" already exists; use --overwrite to replace it.`;
  return undefined;
}

/** The config's own message when one of the corpus's folders is missing, as
 * when its drive is not mounted. */
function missingFolder(
  { name }: RootSet,
  { repoRoot, env }: CorporaConfig,
): string | undefined {
  try {
    // The name is known, so the selection variable is never mentioned.
    resolveRoot(repoRoot, env, name, "corpus");
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const isAudiobookOf = (root: RootSet, path: string): boolean =>
  extname(path).toLowerCase() === ".m4b" && contains(root.corporaDir, path);

/** Whether `path` is `dir` or lies inside it, by their real paths. */
function contains(dir: string, path: string): boolean {
  const rel = relative(realPath(dir), realPath(path));
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** The real path of `path`. What does not exist yet is kept as written, under
 * the real path of the folder it would be in. */
function realPath(path: string): string {
  const full = resolve(path);
  try {
    return realpathSync(full);
  } catch {
    const parent = dirname(full);
    return parent === full ? full : join(realPath(parent), basename(full));
  }
}
