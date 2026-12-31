/**
 * One VTT token resolved against the EPUB side (the player view's active or
 * clicked word). Pure: no React, no DOM, no epub.js; types only from the
 * alignment client and the sync core.
 */

import { tokenRaw } from "@prosodio/align/browser";

import type { PreparedAlignment } from "./alignment-client.ts";
import type { ActiveTokenInfo } from "./player-sync.ts";

/** The VTT token `seq`: its EPUB token (null when unmatched) and its raw text
 * ("" for a seq out of range). */
export function tokenInfoAt(
  prepared: Pick<PreparedAlignment, "artifact" | "epubSeq">,
  seq: number,
): ActiveTokenInfo {
  const epubSeq = prepared.epubSeq[seq] ?? -1;
  return {
    vttSeq: seq,
    epubSeq: epubSeq >= 0 ? epubSeq : null,
    raw: tokenRaw(prepared.artifact.vtt, seq),
  };
}
