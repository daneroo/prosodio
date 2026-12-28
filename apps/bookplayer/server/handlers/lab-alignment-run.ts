/**
 * Nitro-native /api/lab/alignment-run handler: GET tells how the latest full
 * run is doing, POST starts one over every book the player can align (409 when
 * one is under way).
 */
import { defineHandler } from "nitro/h3";
// Not from the package's root, which loads jsdom: bundled, that fails to load.
import { config as alignConfig } from "@prosodio/align/config";
import { resultsPath, runAllBooks, workerFile } from "@prosodio/align/runner";
import type { BookFiles } from "@prosodio/align/runner";

import {
  alignableBooks,
  getAlignmentRuns,
  withoutFolders,
} from "#/lib/alignment-run";
import { getConfig } from "#/lib/config";
import { getLibrary } from "#/lib/library";
import { jsonError } from "#/lib/media";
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
  const books = alignableBooks(
    config.activeRoot,
    getLibrary(config).getIndex().books,
  );
  const started = method === "GET" || startRun(config, books);
  const status: AlignmentRunStatus = {
    books: books.length,
    shippedSteps: alignConfig.steps,
    run: getAlignmentRuns().latest(),
  };
  return Response.json(status, {
    status: started ? 200 : 409,
    headers: { "Cache-Control": "no-store" },
  });
});

function startRun(config: BookplayerConfig, books: Array<BookFiles>): boolean {
  const { repoRoot, activeRoot } = config;
  const { name, corporaDir, transcriptionsDir } = activeRoot;
  return getAlignmentRuns().start(books.length, async (onDone) => {
    try {
      await runAllBooks(name, books, resultsPath(repoRoot, name), {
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
