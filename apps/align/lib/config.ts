import { join } from "node:path";

import { resolveRoots } from "@prosodio/config";

/**
 * Where align-cli finds the books: @prosodio/config's roots, the same ones the
 * bookplayer uses, with the same env overrides. Algorithm parameters live in
 * @prosodio/align (packages/align/src/config.ts), and so does the path of the
 * results file (its runner).
 */
const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

export const config = {
  repoRoot: REPO_ROOT,
  roots: resolveRoots(REPO_ROOT, process.env),
};
