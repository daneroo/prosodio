import { expect, test } from "bun:test";
import type { ProgressSink } from "../progress.ts";
import { untranscribedBooks, type CatalogBook } from "./catalog.ts";
import { renderView } from "./view.ts";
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
  const queue = createQueueController(
    { books: [eligible] },
    { runBook: async () => {} },
  );

  expect(queue.enqueue(eligible.audioPath)).toBe("added");
  expect(queue.enqueue(eligible.audioPath)).toBe("already-waiting");
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [eligible],
  });
});

test("books with conflicting outputs, final transcripts, or no ebook match cannot be queued", () => {
  const catalog = {
    books: [
      book("Conflict", { outputConflict: true }),
      book("Processed", { processed: true }),
      book("Missing EPUB", { hasMatchingEbook: false }),
    ],
  };
  const queue = createQueueController(catalog, { runBook: async () => {} });

  for (const item of catalog.books) {
    expect(queue.enqueue(item.audioPath)).toBe("ineligible");
  }
  expect(queue.snapshot().waiting).toEqual([]);
});

test("bulk adds append eligible filtered books in display order", () => {
  const beta = book("Beta", { hasMatchingEbook: false });
  const alpha = book("Alpha");
  const zulu = book("Zulu", { mtimeMs: 100 });
  const done = book("Done", { processed: true });
  const catalog = { books: [zulu, beta, alpha, done] };
  const queue = createQueueController(catalog, { runBook: async () => {} });

  expect(queue.enqueue(zulu.audioPath)).toBe("added");
  const filtered = untranscribedBooks(catalog, {
    requireEbook: false,
    sort: "filename",
  }).map((book) => book.audioPath);
  const paths = [...filtered, alpha.audioPath, done.audioPath];
  expect(queue.eligibleCount(paths, false)).toBe(2);
  expect(queue.enqueueAll(paths, false)).toBe(2);
  expect(queue.eligibleCount(paths, false)).toBe(0);
  expect(queue.enqueueAll(paths, false)).toBe(0);
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [zulu, alpha, beta],
  });
});

test("waiting order can be edited independently of library order", () => {
  const zulu = book("Zulu");
  const alpha = book("Alpha");
  const beta = book("Beta");
  const books = [zulu, alpha, beta];
  const queue = createQueueController({ books }, { runBook: async () => {} });
  queue.enqueueAll(books.map((item) => item.audioPath));

  queue.moveWaiting(zulu.audioPath, -1);
  queue.moveWaiting(beta.audioPath, -1);
  queue.moveWaiting(zulu.audioPath, 1);
  expect(queue.snapshot().waiting).toEqual([beta, zulu, alpha]);
  queue.removeWaiting(zulu.audioPath);

  const library = queue.snapshot().catalog;
  expect(untranscribedBooks(library, { sort: "filename" })).toEqual([
    alpha,
    beta,
    zulu,
  ]);
  expect(untranscribedBooks(library, { search: "alpha" })).toEqual([alpha]);
  expect(queue.snapshot().waiting).toEqual([beta, alpha]);
});

test("Stop drains the active book and holds waiting books until Start", async () => {
  const first = book("First");
  const next = book("Next");
  const jobs = new Map<
    string,
    ReturnType<typeof Promise.withResolvers<void>>
  >();
  const queue = createQueueController(
    { books: [first, next] },
    {
      runBook(book: CatalogBook) {
        const job = Promise.withResolvers<void>();
        jobs.set(book.audioPath, job);
        return job.promise;
      },
    },
  );

  queue.start();
  queue.enqueue(first.audioPath);
  expect(queue.snapshot().status).toBe("stopped");
  queue.start();
  queue.enqueue(next.audioPath);
  expect(queue.snapshot()).toMatchObject({
    status: "running",
    active: [{ book: first }],
    waiting: [next],
  });
  expect(queue.enqueue(first.audioPath)).toBe("already-active");
  queue.stop();
  queue.start();
  expect(queue.snapshot().status).toBe("stopping");
  expect(queue.enqueueAll([first.audioPath, next.audioPath])).toBe(0);

  const finish = async (book: CatalogBook) => {
    const job = jobs.get(book.audioPath)!;
    job.resolve();
    await job.promise;
  };
  await finish(first);
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    active: [],
    waiting: [next],
  });
  expect(queue.enqueue(first.audioPath)).toBe("ineligible");
  expect(queue.snapshot().catalog.books[0]?.processed).toBe(true);
  queue.start();
  await finish(next);
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    active: [],
    waiting: [],
  });
});

test("two active slots keep progress with each book as another book starts", async () => {
  const books = [book("A"), book("B"), book("C")];
  const jobs = new Map<
    string,
    {
      report: ProgressSink;
      done: ReturnType<typeof Promise.withResolvers<void>>;
    }
  >();
  const queue = createQueueController(
    { books },
    {
      slots: 2,
      runBook(book, report) {
        const done = Promise.withResolvers<void>();
        jobs.set(book.basename, { done, report });
        return done.promise;
      },
    },
  );
  for (const book of books) queue.enqueue(book.audioPath);
  queue.start();
  const a = jobs.get("A")!;
  const b = jobs.get("B")!;
  const converting = {
    phase: "Converting",
    segment: 2,
    segments: 3,
    percent: 27,
  } as const;
  const transcribing = {
    phase: "Transcribing",
    segment: 1,
    segments: 2,
    percent: 68,
  } as const;
  b.report(transcribing);
  a.report(converting);
  expect(queue.snapshot().active).toMatchObject([
    { book: { basename: "A" }, progress: converting },
    { book: { basename: "B" }, progress: transcribing },
  ]);
  const screen = renderView({
    books,
    conflictCount: 0,
    showConflicts: false,
    selected: 2,
    waitingSelected: 0,
    focus: "library",
    search: "",
    requireEbook: true,
    sort: "newest",
    eligibleCount: 0,
    queue: queue.snapshot(),
    message: "",
    rows: 10,
    columns: 80,
  });
  const rows = screen.split("\r\n");
  expect(rows).toHaveLength(10);
  expect(rows).toContain("> C");
  expect(
    rows.some(
      (row) =>
        row.includes("Converting") &&
        row.includes("27%") &&
        row.includes("2/3") &&
        row.endsWith("A"),
    ),
  ).toBe(true);
  expect(
    rows.some(
      (row) =>
        row.includes("Transcribing") &&
        row.includes("68%") &&
        row.includes("1/2") &&
        row.endsWith("B"),
    ),
  ).toBe(true);
  b.done.resolve();
  await b.done.promise;
  expect(queue.snapshot().active).toMatchObject([
    { book: { basename: "A" }, progress: converting },
    { book: { basename: "C" }, progress: { phase: "Probing" } },
  ]);
  queue.stop();
  a.done.resolve();
  await a.done.promise;
  expect(queue.snapshot().status).toBe("stopping");
  const c = jobs.get("C")!;
  c.done.resolve();
  await c.done.promise;
  expect(queue.snapshot().status).toBe("stopped");
});
