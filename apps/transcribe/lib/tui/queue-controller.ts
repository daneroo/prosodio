import { isEligible, type Catalog, type CatalogBook } from "./catalog.ts";

export interface QueueSnapshot {
  status: "stopped";
  waiting: readonly CatalogBook[];
}

export function createQueueController(catalog: Catalog) {
  const booksByPath = new Map(
    catalog.books.map((book) => [book.audioPath, book]),
  );
  const waiting = new Map<string, CatalogBook>();

  return {
    snapshot(): QueueSnapshot {
      return { status: "stopped", waiting: [...waiting.values()] };
    },
    enqueue(audioPath: string) {
      const book = booksByPath.get(audioPath);
      if (!book || !isEligible(book)) return "ineligible";
      if (waiting.has(audioPath)) return "already-waiting";

      waiting.set(audioPath, book);
      return "added";
    },
  };
}
