import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProgressSink } from "../progress.ts";
import { untranscribedBooks, type CatalogBook } from "./catalog.ts";
import { renderView } from "./view.ts";
import { createQueueController } from "./queue-controller.ts";
import { createStorage } from "./storage.ts";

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

test("a successful job exposes its published transcript details in the catalog", async () => {
  const root = mkdtempSync(join(tmpdir(), "prosodio-processed-job-"));
  try {
    const transcriptPath = join(root, "Ready.vtt");
    const ready = book("Ready", { transcriptPath });
    const finished = Promise.withResolvers<void>();
    const queue = createQueueController(
      { books: [ready] },
      {
        async runBook() {
          writeFileSync(
            transcriptPath,
            'WEBVTT\n\nNOTE Provenance\n{"durationSec":730,"elapsedMs":10000}\n',
          );
        },
        onChange() {
          if (queue.snapshot().catalog.books[0]?.processed) finished.resolve();
        },
      },
    );
    queue.enqueue(ready.audioPath);
    queue.start();
    await finished.promise;
    expect(queue.snapshot().catalog.books[0]?.transcript).toMatchObject({
      durationSec: 730,
      throughput: 73,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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
    libraryView: "untranscribed",
    showFailures: false,
    canRetry: false,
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

test("a book failure stays inspectable while the next book succeeds", async () => {
  const damaged = book("Damaged");
  const next = book("Next");
  const logPath = "/work/Damaged/ffprobe.stderr.log";
  const queue = createQueueController(
    { books: [damaged, next] },
    {
      async runBook(item) {
        if (item === damaged) {
          throw Object.assign(new Error("Invalid audio"), { logPath });
        }
      },
    },
  );

  queue.enqueueAll([damaged.audioPath, next.audioPath]);
  queue.start();
  await Promise.resolve();
  await Promise.resolve();

  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [],
    active: [],
    failures: [{ book: damaged, error: "Invalid audio", logPath }],
    catalog: { books: [{ processed: false }, { processed: true }] },
  });
});

test("a shared preflight failure holds waiting books while a sibling finishes", async () => {
  const first = book("First");
  const sibling = book("Sibling");
  const waiting = book("Waiting");
  const firstDone = Promise.withResolvers<void>();
  const siblingDone = Promise.withResolvers<void>();
  let preflightError: string | undefined;
  const queue = createQueueController(
    { books: [first, sibling, waiting] },
    {
      slots: 2,
      preflight: () => preflightError,
      runBook(item) {
        if (item === first) return firstDone.promise;
        if (item === sibling) return siblingDone.promise;
        return Promise.resolve();
      },
    },
  );
  queue.enqueueAll([first.audioPath, sibling.audioPath, waiting.audioPath]);
  queue.start();
  preflightError = "Transcript directory is unwritable";
  firstDone.resolve();
  await firstDone.promise;
  expect(queue.snapshot()).toMatchObject({
    status: "stopping",
    active: [{ book: sibling }],
    waiting: [waiting],
    error: preflightError,
    failures: [],
  });

  preflightError = undefined;
  queue.start();
  siblingDone.resolve();
  await siblingDone.promise;
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [waiting],
    active: [],
    error: "Transcript directory is unwritable",
  });

  queue.start();
  await Promise.resolve();
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [],
    error: undefined,
    catalog: {
      books: [{ processed: true }, { processed: true }, { processed: true }],
    },
  });
});

test("Retry uses Add eligibility and appends without starting the queue", async () => {
  const failed = book("Failed", { hasMatchingEbook: false });
  const next = book("Next");
  const attempt = Promise.withResolvers<void>();
  const queue = createQueueController(
    { books: [failed, next] },
    {
      runBook: (item) =>
        item === failed ? attempt.promise : Promise.resolve(),
    },
  );

  queue.enqueue(failed.audioPath, false);
  queue.start();
  attempt.reject(new Error("Invalid audio"));
  await attempt.promise.catch(() => {});
  expect(queue.canRetry(0)).toBe(false);
  expect(queue.retry(0)).toBe("ineligible");

  queue.enqueue(next.audioPath);
  expect(queue.canRetry(0, false)).toBe(true);
  expect(queue.retry(0, false)).toBe("added");
  expect(queue.retry(0, false)).toBe("already-waiting");
  expect(queue.enqueue(failed.audioPath, false)).toBe("already-waiting");
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    waiting: [next, failed],
  });
});

test("a running retry deduplicates and success disables earlier retries", async () => {
  const failed = book("Failed");
  const attempts: ReturnType<typeof Promise.withResolvers<void>>[] = [];
  const queue = createQueueController(
    { books: [failed] },
    {
      runBook() {
        const attempt = Promise.withResolvers<void>();
        attempts.push(attempt);
        return attempt.promise;
      },
    },
  );
  queue.enqueue(failed.audioPath);
  queue.start();
  for (let index = 0; index < 2; index++) {
    const attempt = attempts[index]!;
    attempt.reject(new Error("Invalid audio"));
    await attempt.promise.catch(() => {});
    expect(queue.retry(index)).toBe("added");
    queue.start();
    expect(queue.retry(index)).toBe("already-active");
    expect(queue.enqueue(failed.audioPath)).toBe("already-active");
  }

  const success = attempts[2]!;
  success.resolve();
  await success.promise;
  expect(queue.snapshot().failures).toHaveLength(2);
  expect(queue.snapshot().catalog.books[0]?.processed).toBe(true);
  for (const index of [0, 1]) {
    expect(queue.canRetry(index)).toBe(false);
    expect(queue.retry(index)).toBe("ineligible");
  }
});

test("the Failed view shows the selected book, error, log, and Retry availability", async () => {
  const damaged = book("Damaged");
  const attempt = Promise.withResolvers<void>();
  const queue = createQueueController(
    { books: [damaged] },
    { runBook: () => attempt.promise },
  );
  queue.enqueue(damaged.audioPath);
  queue.start();
  const logPath = "/work/Damaged/ffprobe.stderr.log";
  attempt.reject(Object.assign(new Error("Invalid audio"), { logPath }));
  await attempt.promise.catch(() => {});

  const screen = () =>
    renderView({
      books: [],
      conflictCount: 0,
      libraryView: "untranscribed",
      showFailures: true,
      canRetry: queue.canRetry(0),
      selected: 0,
      waitingSelected: 0,
      focus: "library",
      search: "",
      requireEbook: true,
      sort: "newest",
      eligibleCount: 0,
      queue: queue.snapshot(),
      message: "",
      rows: 24,
      columns: 80,
    });

  expect(screen()).toContain("Failed (1)");
  expect(screen()).toContain("> Damaged");
  expect(screen()).toContain("Invalid audio");
  expect(screen()).toContain(logPath);
  expect(screen()).toContain("Enter Retry");
  queue.retry(0);
  expect(screen()).not.toContain("Enter Retry");
});

test("force exit interrupts every active job and waits for them to finish", async () => {
  const books = [book("First"), book("Second"), book("Waiting")];
  const signals: AbortSignal[] = [];
  const children = books.slice(0, 2).map(() => Promise.withResolvers<void>());
  const queue = createQueueController(
    { books },
    {
      slots: 2,
      async runBook(_, __, signal) {
        const child = children[signals.length]!;
        signals.push(signal);
        await child.promise;
        signal.throwIfAborted();
      },
    },
  );
  queue.enqueueAll(books.map((item) => item.audioPath));
  queue.start();
  queue.stop();
  expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);

  let exited = false;
  const exit = queue.cancelActive().then(() => {
    exited = true;
  });
  expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
  children[0]!.resolve();
  await children[0]!.promise;
  expect(exited).toBe(false);
  children[1]!.resolve();
  await exit;
  expect(queue.snapshot()).toMatchObject({
    status: "stopped",
    active: [],
    waiting: [books[2]],
    catalog: { books: books.map(() => ({ processed: false })) },
  });
});

for (const outcome of ["success", "failure"]) {
  test(`dispatch waits for confirmed cleanup to settle on ${outcome}`, async () => {
    const ready = book("Ready");
    const cleaning = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const queue = createQueueController(
      { books: [ready] },
      {
        runBook: async () => started.resolve(),
        storage: {
          clean: () => cleaning.promise,
          cleanRun: async () => {},
        },
      },
    );

    const cleanup = queue.cleanStorage({ cache: true, work: true });
    queue.enqueue(ready.audioPath);
    queue.start();
    expect(queue.snapshot()).toMatchObject({
      cleaning: true,
      active: [],
      waiting: [ready],
    });
    if (outcome === "success") cleaning.resolve();
    else cleaning.reject(new Error("Permission denied"));
    expect(await cleanup).toBe(outcome === "success");
    expect(queue.snapshot().cleaning).toBe(false);
    queue.start();
    await started.promise;
  });
}

test("active jobs prevent cleanup and failed log removal preserves failure history", async () => {
  const root = mkdtempSync(join(tmpdir(), "prosodio-failed-work-"));
  try {
    const workDir = join(root, "work");
    const runDir = join(workDir, "failed");
    mkdirSync(runDir, { recursive: true });
    const logPath = join(runDir, "stderr.log");
    writeFileSync(logPath, "bad audio");
    const damaged = book("Damaged");
    const attempt = Promise.withResolvers<void>();
    const queue = createQueueController(
      { books: [damaged] },
      {
        runBook: () => attempt.promise,
        storage: createStorage({ workDir, cacheDir: join(root, "cache") }),
      },
    );
    queue.enqueue(damaged.audioPath);
    queue.start();
    expect(await queue.cleanStorage({ cache: true, work: true })).toBe(false);
    attempt.reject(Object.assign(new Error("Invalid audio"), { logPath }));
    await attempt.promise.catch(() => {});
    expect(existsSync(logPath)).toBe(true);

    await queue.cleanStorage({ cache: true, work: false });
    expect(queue.snapshot().failures[0]?.logRemoved).toBeFalsy();
    expect(await queue.cleanStorage({ cache: false, work: true })).toBe(true);
    expect(existsSync(logPath)).toBe(false);
    expect(queue.snapshot().failures).toMatchObject([
      { error: "Invalid audio", logPath, logRemoved: true },
    ]);
    expect(queue.canRetry(0)).toBe(true);
    const screen = renderView({
      books: [],
      conflictCount: 0,
      libraryView: "untranscribed",
      showFailures: true,
      canRetry: true,
      selected: 0,
      waitingSelected: 0,
      focus: "library",
      search: "",
      requireEbook: true,
      sort: "newest",
      eligibleCount: 0,
      queue: queue.snapshot(),
      message: "",
      rows: 24,
      columns: 80,
    });
    expect(screen).toContain("Log removed");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Home offers cleanup and confirmation shows the selected scope and usage", () => {
  const queue = createQueueController(
    { books: [] },
    { runBook: async () => {} },
  );
  const view = {
    books: [],
    conflictCount: 0,
    libraryView: "untranscribed",
    showFailures: false,
    canRetry: false,
    selected: 0,
    waitingSelected: 0,
    focus: "library",
    search: "",
    requireEbook: true,
    sort: "newest",
    eligibleCount: 0,
    queue: queue.snapshot(),
    message: "",
    rows: 24,
    columns: 80,
    storage: { cache: { count: 2, bytes: 80 }, work: { count: 1, bytes: 172 } },
  } as const;
  const home = renderView(view);
  expect(home).toContain("X Clean all");
  expect(home).toContain("Cache  2 files · 80 B");
  expect(home).toContain("Work  1 run · 172 B");
  expect(home).toContain("Auto-clean [On]");
  const confirmation = renderView({
    ...view,
    cleanupScopes: { cache: true, work: false },
  });
  expect(confirmation).toContain("[x] C Cache  2 files · 80 B");
  expect(confirmation).toContain("[ ] W Work  1 run · 172 B");
  expect(confirmation).toContain("Enter Clean selected");
});

test("successful Work is cleaned by default, can be kept, and cleanup errors preserve Processed", async () => {
  const root = mkdtempSync(join(tmpdir(), "prosodio-successful-work-"));
  try {
    const workDir = join(root, "work");
    mkdirSync(workDir);
    const books = ["Cleaned", "Kept", "CleanupError"].map((name) =>
      book(name, { transcriptPath: join(root, name + ".vtt") }),
    );
    const queue = createQueueController(
      { books },
      {
        storage: createStorage({ workDir, cacheDir: join(root, "cache") }),
        async runBook(book) {
          const runWorkDir = join(workDir, book.basename);
          if (book.basename === "CleanupError") writeFileSync(runWorkDir, "");
          else {
            mkdirSync(runWorkDir);
            writeFileSync(join(runWorkDir, "stdout.log"), "complete");
          }
          writeFileSync(book.transcriptPath, "WEBVTT\n");
          return { runWorkDir };
        },
      },
    );
    async function runNext(name: string) {
      queue.enqueue(join("/books", name + ".m4b"));
      queue.start();
      await Bun.sleep(0);
      while (queue.snapshot().active.length) await Bun.sleep(1);
      expect(
        queue.snapshot().catalog.books.find((book) => book.basename === name)
          ?.processed,
      ).toBe(true);
    }

    expect(queue.snapshot().autoClean).toBe(true);
    await runNext("Cleaned");
    expect(existsSync(join(workDir, "Cleaned"))).toBe(false);
    queue.toggleAutoClean();
    await runNext("Kept");
    expect(existsSync(join(workDir, "Kept", "stdout.log"))).toBe(true);
    queue.toggleAutoClean();
    await runNext("CleanupError");
    expect(queue.snapshot().cleanupError).toContain("CleanupError");
    expect(queue.snapshot().failures).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
