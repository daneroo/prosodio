import { expect, test } from "bun:test";
import type { CatalogBook } from "./catalog.ts";
import { createQueueController } from "./queue-controller.ts";

function book(name: string, overrides: Partial<CatalogBook> = {}): CatalogBook {
  return {
    audioPath: `/books/${name}.m4b`,
    relativePath: `${name}.m4b`,
    basename: name,
    mtimeMs: 0,
    hasMatchingEbook: true,
    transcriptPath: `/transcripts/${name}.vtt`,
    processed: false,
    outputConflict: false,
    ...overrides,
  };
}

test("adding an eligible book leaves it waiting once in the stopped queue", () => {
  const eligible = book("Ready");
  const queue = createQueueController({ books: [eligible] });

  expect(queue.enqueue(eligible.audioPath)).toBe("added");
  expect(queue.enqueue(eligible.audioPath)).toBe("already-waiting");
  expect(queue.snapshot()).toEqual({ status: "stopped", waiting: [eligible] });
});

test("books with conflicting outputs, final transcripts, or no ebook match cannot be queued", () => {
  const catalog = {
    books: [
      book("Conflict", { outputConflict: true }),
      book("Processed", { processed: true }),
      book("Missing EPUB", { hasMatchingEbook: false }),
    ],
  };
  const queue = createQueueController(catalog);

  for (const item of catalog.books) {
    expect(queue.enqueue(item.audioPath)).toBe("ineligible");
  }
  expect(queue.snapshot().waiting).toEqual([]);
});
