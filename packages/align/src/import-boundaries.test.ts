import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

/**
 * Which modules may load which. Only imports that exist at run time count:
 * a type import loads nothing.
 */

const REPO_ROOT = join(import.meta.dir, "..", "..", "..");
const PLAYER = join(REPO_ROOT, "apps", "bookplayer", "src");
const EVALUATION = "packages/align/src/evaluation.ts";
const RUNNER = "packages/align/src/runner.ts";
const CHANCE = "packages/align/src/chance.ts";
const SAMPLE = "packages/align/src/sample.ts";
const DRAW_FILES = "packages/align/src/draw-files.ts";
const DRAW = "packages/align/src/draw.ts";
const NOT_FOR_THE_PLAYER = [
  EVALUATION,
  RUNNER,
  CHANCE,
  SAMPLE,
  DRAW,
  DRAW_FILES,
];

/** Everything these files load: repo files by path, packages by name. */
function loadedFrom(entries: string[]): Set<string> {
  const loaded = new Set<string>();
  const queue = [...entries];
  for (const file of queue) {
    const name = relative(REPO_ROOT, file);
    if (loaded.has(name)) continue;
    loaded.add(name);
    if (!/\.tsx?$/.test(file)) continue;
    for (const specifier of importsOf(file)) {
      const target = repoFile(specifier, file);
      if (target) queue.push(target);
      else loaded.add(specifier);
    }
  }
  return loaded;
}

function importsOf(file: string): string[] {
  const loader = file.endsWith("x") ? "tsx" : "ts";
  // The transpiler drops type imports, as the bundler does.
  const code = new Bun.Transpiler({ loader }).transformSync(
    readFileSync(file, "utf8"),
  );
  return new Bun.Transpiler({ loader: "js" })
    .scanImports(code)
    .map((found) => found.path);
}

/** The file in this repo a specifier stands for; undefined for a package. */
function repoFile(specifier: string, from: string): string | undefined {
  const path = specifier.replace(/\?.*$/, "").replace(/^#\//, `${PLAYER}/`);
  if (!/^[./]|^@prosodio\//.test(path)) return undefined;
  return Bun.resolveSync(
    path.startsWith(".") ? resolve(dirname(from), path) : path,
    dirname(from),
  );
}

describe("import boundaries", () => {
  test("evaluation loads nothing but pure modules of this package", () => {
    expect([...loadedFrom([join(REPO_ROOT, EVALUATION)])].sort()).toEqual([
      "packages/align/src/cue-times.ts",
      EVALUATION,
      "packages/align/src/reconcile.ts",
    ]);
  });

  test("so do the chance rate and the drawing of matches", () => {
    const entries = [CHANCE, SAMPLE].map((file) => join(REPO_ROOT, file));
    expect([...loadedFrom(entries)].sort()).toEqual([
      CHANCE,
      "packages/align/src/cue-times.ts",
      EVALUATION,
      "packages/align/src/excerpt.ts",
      "packages/align/src/lis.ts",
      "packages/align/src/match-region.ts",
      "packages/align/src/matcher.ts",
      "packages/align/src/reconcile.ts",
      SAMPLE,
    ]);
  });

  test("a bundled server can start a run without loading jsdom", () => {
    const handler = "apps/bookplayer/server/handlers/lab-alignment-run.ts";
    const loaded = loadedFrom([join(REPO_ROOT, handler)]);
    expect(loaded).toContain(RUNNER);
    expect(loaded).not.toContain("jsdom");
  });

  test("the matcher doesn't load the evaluation", () => {
    const loaded = loadedFrom([join(import.meta.dir, "matcher.ts")]);
    for (const file of NOT_FOR_THE_PLAYER) expect(loaded).not.toContain(file);
  });

  test("the player's pages load none of what measures or draws", async () => {
    const pages = await Array.fromAsync(
      new Glob("routes/player/*.tsx").scan({ cwd: PLAYER, absolute: true }),
    );
    expect(pages.length).toBeGreaterThan(0);
    const loaded = loadedFrom(pages);
    // The walk did reach the player and the matcher's browser half.
    expect(loaded).toContain("apps/bookplayer/src/components/PlayerView.tsx");
    expect(loaded).toContain("packages/align/browser.ts");
    for (const file of NOT_FOR_THE_PLAYER) expect(loaded).not.toContain(file);
  });
});
