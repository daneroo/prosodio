/**
 * Nitro-native /api/lab/alignment/:bookId handler: a book's alignment for the
 * lab's alignment pages, computed on every visit.
 */
import { defineHandler } from "nitro/h3";

import { computeAlignment } from "#/lib/alignment-bytes";
import { createAlignmentMemory } from "#/lib/alignment-memory";
import { serveAlignment } from "#/server/alignment";

// Size 0 remembers nothing; it only lets requests made at the same time share
// one computation. On the dev server React runs a page's effects twice, so
// every visit makes two.
const readAlignment = createAlignmentMemory({
  size: 0,
  compute: computeAlignment,
  log: () => {},
});

export default defineHandler((event) =>
  serveAlignment(event.context.params?.bookId ?? "", event.req, readAlignment),
);
