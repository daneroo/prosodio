/**
 * Shared by the two alignment endpoints: resolve the book's files, read its
 * alignment, answer. How it is read is the caller's choice: remembered for the
 * player and Locate, always computed for the lab's alignment pages.
 */
import { alignmentResponse } from "#/lib/alignment-http";
import { assetPath, jsonError } from "#/lib/media";
import { resolveBook } from "#/server/assets";
import type { ReadAlignment } from "#/lib/alignment-memory";

export async function serveAlignment(
  bookId: string,
  request: Request,
  readAlignment: ReadAlignment,
): Promise<Response> {
  const resolved = resolveBook(bookId);
  if (resolved instanceof Response) return resolved;
  const { config, book } = resolved;

  const vttPath = assetPath(config, book, "vtt");
  const epubPath = assetPath(config, book, "epub");
  if (!vttPath || !epubPath) {
    return jsonError(
      404,
      "ASSET_UNAVAILABLE",
      "This book has no alignment (needs both EPUB and transcript).",
    );
  }

  const alignment = await readAlignment({
    bookId,
    root: config.activeRoot.name,
    base: book.basename,
    vttPath,
    epubPath,
  });
  return alignmentResponse(alignment, request);
}
