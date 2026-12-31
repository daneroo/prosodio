/** The alignment as the browser gets it, in the form the evaluation counts. So
 * a book's page and a full run count with the same code. */

import type { EvaluatedAlignment } from "@prosodio/align/evaluation";

import type { PreparedAlignment } from "#/lib/alignment-client";

export function evaluatedArtifact({
  artifact,
  tokenStart,
}: PreparedAlignment): EvaluatedAlignment {
  const model = artifact.source.vttProvenance?.model;
  return {
    vtt: {
      words: tokenStart.map((timeSec) => ({ timeSec })),
      cues: artifact.vtt.cues.endSec.map((endSec) => ({ endSec })),
      ...(typeof model === "string" && { provenance: { model } }),
    },
    epub: { tokens: { length: artifact.epub.tokens.spineIndex.length } },
    spans: artifact.match.spans,
    gaps: artifact.match.gaps,
    steps: artifact.match.steps,
  };
}
