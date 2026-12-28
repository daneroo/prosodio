import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { alignDataFolder } from "./data-folder.ts";
import {
  drawSchema,
  verdictsSchema,
  withVerdicts,
  type Draw,
  type JudgedDraw,
  type Verdict,
} from "./draw.ts";

/**
 * Where draws are kept: a folder each, `data/align/draws/<name>/`. Verdicts
 * can't be computed again, so nothing here writes to a draw that exists, and
 * everyone who judges it has a file of their own:
 *
 * - `draw.json`: the matches, without any verdict.
 * - `<judge>.json`: that judge's verdicts.
 * - `ruling.json`: Daniel's, in the same form.
 *
 * They hold text from the books, so they are private like them.
 */

const MATCHES = "draw.json";
const RULING = "ruling.json";

export function drawsFolder(repoRoot: string): string {
  return join(alignDataFolder(repoRoot), "draws");
}

/** One draw per seed: more matches of the same step take another one. */
export function drawName({
  root,
  step,
  seed,
}: Pick<Draw, "root" | "step" | "seed">): string {
  return `${root}-step-${step}-seed-${seed}`;
}

/** The lowest seed, from 1, this step wasn't drawn with yet. */
export function unusedSeed(
  folder: string,
  { root, step }: Pick<Draw, "root" | "step">,
): number {
  let seed = 1;
  while (existsSync(join(folder, drawName({ root, step, seed })))) seed += 1;
  return seed;
}

/** Throws, before anything is computed, if there already is such a draw. */
export function refuseExisting(
  folder: string,
  draw: Pick<Draw, "root" | "step" | "seed">,
): void {
  const path = join(folder, drawName(draw));
  if (existsSync(path)) {
    throw new Error(
      `${path} exists, and draws are never overwritten; use another seed`,
    );
  }
}

/** Gives the path of the matches. */
export function writeDraw(folder: string, draw: Draw): string {
  refuseExisting(folder, draw);
  const path = join(folder, drawName(draw));
  mkdirSync(folder, { recursive: true });
  // Not recursive, and "wx": both fail if someone else was faster.
  mkdirSync(path);
  const file = join(path, MATCHES);
  writeFileSync(file, `${JSON.stringify(drawSchema.parse(draw), null, 2)}\n`, {
    flag: "wx",
  });
  return file;
}

/** The names of all draws. */
export function listDraws(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => existsSync(join(folder, name, MATCHES)))
    .sort();
}

/**
 * The matches of one draw with all that was said of them so far. A verdict file
 * that doesn't follow the format is left out and listed as invalid.
 */
export function readDraw(folder: string, name: string): JudgedDraw {
  const path = join(folder, name);
  const draw = readJson(join(path, MATCHES), drawSchema);
  const ids = new Set(draw.matches.map((match) => match.id));
  const given: Record<string, Record<string, Verdict>> = {};
  const invalid: JudgedDraw["invalid"] = [];
  for (const file of readdirSync(path).sort()) {
    if (!file.endsWith(".json") || file === MATCHES) continue;
    try {
      const verdicts = readJson(join(path, file), verdictsSchema);
      const unknown = Object.keys(verdicts).find((id) => !ids.has(id));
      if (unknown !== undefined) {
        throw new Error(`no match has the id "${unknown}"`);
      }
      given[file] = verdicts;
    } catch (error) {
      invalid.push({ file, problem: (error as Error).message });
    }
  }
  const { [RULING]: rulings = {}, ...judges } = given;
  const byJudge = Object.fromEntries(
    Object.entries(judges).map(([file, verdicts]) => [
      file.replace(/\.json$/, ""),
      verdicts,
    ]),
  );
  return { ...withVerdicts(draw, byJudge, rulings), invalid };
}

function readJson<Data>(path: string, schema: z.ZodType<Data>): Data {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Error(`${path}: ${(error as Error).message}`, { cause: error });
  }
  const result = schema.safeParse(json);
  if (result.success) return result.data;
  const problems = result.error.issues
    .slice(0, 5)
    .map(({ path: at, message }) => `${at.join(".")}: ${message}`);
  throw new Error(`${path}: ${problems.join("; ")}`);
}
