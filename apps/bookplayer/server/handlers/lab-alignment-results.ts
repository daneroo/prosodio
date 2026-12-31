/**
 * Nitro-native GET /api/lab/alignment-results handler: the last full run, from
 * the lab or the CLI; null before the first.
 */

import { readResults, resultsPath } from "@prosodio/align/runner";
import { defineHandler } from "nitro/h3";

import { getConfig } from "#/lib/config";
import { jsonError } from "#/lib/media";

export default defineHandler(() => {
  const { repoRoot, activeRoot } = getConfig();
  try {
    return Response.json(
      readResults(resultsPath(repoRoot, activeRoot.name)) ?? null,
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.warn(`[alignment-results] ${String(error)}`);
    return jsonError(
      500,
      "RESULTS_UNREADABLE",
      "The results file isn't one this version can read; a new run replaces it.",
    );
  }
});
