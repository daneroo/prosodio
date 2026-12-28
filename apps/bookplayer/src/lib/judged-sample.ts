/**
 * What the lab's sample page shows, read from the draws' files on every
 * request. Only reads: draws are made by the align CLI, verdicts are written by
 * the judges.
 */
import { listDraws, readDraw } from "@prosodio/align/draw-files";
import type { JudgedDraw } from "@prosodio/align/draw";

import { withoutFolders } from "./without-folders.ts";

export interface DrawSummary extends Pick<JudgedDraw, "step" | "seed"> {
  name: string;
  /** How many matches it has. */
  count: number;
}

/** Its invalid files are among the `problems`, without their folders. */
type ShownDraw = Omit<JudgedDraw, "invalid"> & { name: string };

export interface JudgedSample {
  root: string;
  /** This root's draws, by step, then seed. */
  draws: Array<DrawSummary>;
  /** The one asked for; the newest if none was. null if there isn't one. */
  draw: ShownDraw | null;
  /** By book id, the audio's length; null while the library doesn't know it. A
   * book that isn't in the library is missing. */
  audioSec: Record<string, number | null>;
  /** Draws and verdict files that can't be used, and why. */
  problems: Array<string>;
}

/** Books are only in the library of their own root, so other draws stay out. */
export function readJudgedSample(
  folder: string,
  root: string,
  wanted: string | undefined,
  audioSecOf: (bookId: string) => number | null | undefined,
): JudgedSample {
  const problems: Array<string> = [];
  const draws = listDraws(folder)
    .filter((name) => name.startsWith(`${root}-`))
    .flatMap((name) => {
      try {
        return [{ ...readDraw(folder, name), name }];
      } catch (error) {
        problems.push((error as Error).message);
        return [];
      }
    })
    .sort((a, b) => a.step - b.step || a.seed - b.seed);
  const newest = [...draws].sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  const found =
    (wanted === undefined
      ? newest
      : draws.find(({ name }) => name === wanted)) ?? null;
  if (wanted !== undefined && !found) {
    problems.push(`There is no draw ${wanted} to show.`);
  }
  let draw: ShownDraw | null = null;
  if (found) {
    const { invalid, ...shown } = found;
    draw = shown;
    problems.push(...invalid.map(({ problem }) => problem));
  }

  const audioSec: JudgedSample["audioSec"] = {};
  for (const { bookId } of draw?.matches ?? []) {
    const length = audioSecOf(bookId);
    if (length !== undefined) audioSec[bookId] = length;
  }
  return {
    root,
    draws: draws.map(({ name, step, seed, matches }) => ({
      name,
      step,
      seed,
      count: matches.length,
    })),
    draw,
    audioSec,
    problems: problems.map((problem) => withoutFolders(problem, [folder])),
  };
}
