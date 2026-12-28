/**
 * Nitro-native /api/lab/alignment-run handler: GET tells how the latest full
 * run is doing, POST starts one over every book the player can align (409 when
 * one is under way).
 */
import { defineHandler } from "nitro/h3";
// Not from the package's root, which loads jsdom: bundled, that fails to load.
import { config as alignConfig } from "@prosodio/align/config";
import { resultsPath, runAllBooks, workerFile } from "@prosodio/align/runner";
import { alignableBooks } from "@prosodio/corpus";
import type { AlignableBooks } from "@prosodio/corpus";

import { getAlignmentRuns } from "#/lib/alignment-run";
import { getConfig } from "#/lib/config";
import { getLibrary } from "#/lib/library";
import { jsonError } from "#/lib/media";
import { withoutFolders } from "#/lib/without-folders";
import type { AlignmentRunStatus } from "#/lib/alignment-run";
import type { BookplayerConfig } from "#/lib/config";

export default defineHandler((event) => {
  const { method } = event.req;
  if (method !== "GET" && method !== "POST") {
    return jsonError(
      405,
      "METHOD_NOT_ALLOWED",
      "Only GET and POST are supported.",
    );
  }
  const config = getConfig();
  // The library's own list, so what is measured is what the player plays. A
  // file gone since the last scan makes its book fail, by name.
  const library = alignableBooks(
    config.activeRoot,
    getLibrary(config).getIndex(),
  );
  const started = method === "GET" || startRun(config, library);
  const status: AlignmentRunStatus = {
    books: library.books.length,
    shippedSteps: alignConfig.steps,
    run: getAlignmentRuns().latest(),
  };
  return Response.json(status, {
    status: started ? 200 : 409,
    headers: { "Cache-Control": "no-store" },
  });
});

function startRun(config: BookplayerConfig, library: AlignableBooks): boolean {
  const { repoRoot, activeRoot } = config;
  const { name, corporaDir, transcriptionsDir } = activeRoot;
  return getAlignmentRuns().start(library.books.length, async (onDone) => {
    try {
      await runAllBooks(name, library, resultsPath(repoRoot, name), {
        workerFile: workerFile(repoRoot),
        onBook: ({ done }) => onDone(done),
      });
    } catch (error) {
      console.warn(`[alignment-run] ${String(error)}`);
      const message = error instanceof Error ? error.message : String(error);
      const folders = [corporaDir, transcriptionsDir, repoRoot];
      throw new Error(withoutFolders(message, folders), { cause: error });
    }
  });
}
