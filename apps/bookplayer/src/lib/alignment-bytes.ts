/**
 * Computes one book's alignment as the bytes the endpoints serve. Always
 * computes; remembering is the player endpoint's business
 * (alignment-memory.ts). @prosodio/align is imported dynamically so jsdom
 * never enters a client module graph.
 */

import { readFileSync } from "node:fs";

/** What one book's alignment is computed from. */
export interface AlignmentSource {
  bookId: string;
  /** Root name and basename, recorded in the alignment. */
  root: string;
  base: string;
  vttPath: string;
  epubPath: string;
}

/** The alignment's JSON, gzipped: about a sixth of the size, and what
 * browsers ask for. */
export interface AlignmentBytes {
  gzip: Uint8Array<ArrayBuffer>;
  etag: string;
}

export async function computeAlignment(
  source: AlignmentSource,
): Promise<AlignmentBytes> {
  const align = await import("@prosodio/align");
  const vttText = readFileSync(source.vttPath, "utf8");
  const epubBytes = await Bun.file(source.epubPath).arrayBuffer();
  const alignment = await align.alignBook(vttText, epubBytes);
  const { root, base } = source;
  return encodeAlignment(
    JSON.stringify(align.buildAlignmentArtifact(alignment, { root, base })),
  );
}

/** The tag comes from the content, so it changes exactly when the answer
 * does, whatever caused it: the files, the steps or the code. Weak, because
 * the gzipped and plain answers share it. */
export function encodeAlignment(json: string): AlignmentBytes {
  const hash = new Bun.CryptoHasher("sha256").update(json).digest("base64url");
  return { gzip: Bun.gzipSync(json), etag: `W/"${hash}"` };
}
