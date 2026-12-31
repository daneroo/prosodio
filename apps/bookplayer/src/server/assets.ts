/**
 * Shared handler behind the four /api/<kind>/$bookId file routes: validate the
 * id, resolve the book and asset inside the active root, and serve with the
 * right semantics. The alignment endpoints share the book lookup.
 */

import type { BookRecord } from "@prosodio/corpus";

import { getConfig } from "#/lib/config";
import type { BookplayerConfig } from "#/lib/config";
import { getLibrary } from "#/lib/library";
import {
  BOOK_ID_RE,
  assetPath,
  jsonError,
  serveAudio,
  serveFile,
} from "#/lib/media";
import type { AssetKind } from "#/lib/media";

export function serveAsset(
  kind: AssetKind,
  bookId: string,
  request: Request,
): Response {
  const resolved = resolveAsset(kind, bookId);
  if (resolved instanceof Response) return resolved;

  return kind === "audio"
    ? serveAudio(resolved, request)
    : serveFile(resolved, request.signal);
}

/** Resolve one validated library asset without choosing a response transport. */
export function resolveAsset(
  kind: AssetKind,
  bookId: string,
): string | Response {
  const resolved = resolveBook(bookId);
  if (resolved instanceof Response) return resolved;
  const absPath = assetPath(resolved.config, resolved.book, kind);
  if (!absPath) {
    return jsonError(404, "ASSET_UNAVAILABLE", `This book has no ${kind}.`);
  }
  return absPath;
}

/** Look up a validated id in the active root's library. */
export function resolveBook(
  bookId: string,
): { config: BookplayerConfig; book: BookRecord } | Response {
  if (!BOOK_ID_RE.test(bookId)) {
    return jsonError(400, "INVALID_BOOK_ID", "Book ids are 12 hex chars.");
  }
  const config = getConfig();
  const library = getLibrary(config);
  library.getIndex();
  const book = library.getBook(bookId);
  if (!book) {
    return jsonError(404, "BOOK_NOT_FOUND", "No book with this id.");
  }
  return { config, book };
}
