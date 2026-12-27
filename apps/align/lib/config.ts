import { join } from "node:path";
import { resolveRoots } from "@prosodio/config";

/**
 * Single source for align-cli's paths. The roots are @prosodio/config's, the
 * same ones the bookplayer uses, with the same env overrides. Algorithm
 * parameters live in @prosodio/align (packages/align/src/config.ts). Committed
 * public fixtures anchor at REPO_ROOT; private outputs anchor at the app
 * directory.
 */
const APP_DIR = join(import.meta.dir, "..");
const REPO_ROOT = join(APP_DIR, "..", "..");

const ALICE = "Lewis Carroll - Alices Adventures in Wonderland";

export const config = {
  appDir: APP_DIR,
  // Private, gitignored, nested LOCAL-ONLY git repo (see docs/privacy.md).
  // Everything under it derives from private corpora and is never committed.
  reportsDir: join(APP_DIR, "reports"),
  // Committed public test fixtures — NOT volatile data, anchored at REPO_ROOT.
  fixturesDir: join(REPO_ROOT, "fixtures"),
  // The committed end-to-end triplet. The m4b is gitignored/refetched and not
  // needed to align; tests feed the VTT + EPUB directly.
  aliceVtt: join(REPO_ROOT, "fixtures", "transcriptions", `${ALICE}.vtt`),
  aliceEpub: join(REPO_ROOT, "fixtures", "audiobooks", ALICE, `${ALICE}.epub`),
  aliceM4b: join(REPO_ROOT, "fixtures", "audiobooks", ALICE, `${ALICE}.m4b`),
  roots: resolveRoots(REPO_ROOT, process.env),
};
