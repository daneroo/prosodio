/**
 * Nitro-native /api/alignment/:bookId handler: a book's alignment for the
 * player and Locate, from memory when it is one of the last few used.
 */

import { defineHandler } from "nitro/h3";

import { computeAlignment } from "#/lib/alignment-bytes";
import { createAlignmentMemory } from "#/lib/alignment-memory";
import { getConfig } from "#/lib/config";
import { serveAlignment } from "#/server/alignment";

const readAlignment = createAlignmentMemory({
  size: getConfig().rememberedAlignments,
  compute: computeAlignment,
});

export default defineHandler((event) =>
  serveAlignment(event.context.params?.bookId ?? "", event.req, readAlignment),
);
