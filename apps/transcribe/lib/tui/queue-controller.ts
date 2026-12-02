import { existsSync } from "node:fs";
import type { BookProgress, ProgressSink } from "../progress.ts";
import type { createStorage, StorageScopes } from "./storage.ts";
import {
  isEligible,
  readTranscriptDetails,
  type Catalog,
  type CatalogBook,
} from "./catalog.ts";

interface ActiveBook {
  progress: BookProgress;
  book: CatalogBook;
}

interface BookFailure {
  book: CatalogBook;
  error: string;
  logPath?: string;
  logRemoved?: boolean;
}

export interface QueueSnapshot {
  catalog: Catalog;
  status: "stopped" | "running" | "stopping";
  waiting: readonly CatalogBook[];
  active: readonly ActiveBook[];
  failures: readonly BookFailure[];
  error?: string;
  cleaning: boolean;
  autoClean: boolean;
  cleanupError?: string;
}

interface QueueOptions {
  slots?: 1 | 2;
  preflight?(): string | undefined;
  runBook(
    book: CatalogBook,
    report: ProgressSink,
    signal: AbortSignal,
  ): Promise<void | { runWorkDir?: string }>;
  storage?: Pick<ReturnType<typeof createStorage>, "clean" | "cleanRun">;
  onChange?(): void;
}

export function createQueueController(catalog: Catalog, options: QueueOptions) {
  const booksByPath = new Map(
    catalog.books.map((book) => [book.audioPath, book]),
  );
  let waiting = new Map<string, CatalogBook>();
  const active = new Map<string, ActiveBook>();
  const failures: BookFailure[] = [];
  let status: QueueSnapshot["status"] = "stopped";
  let error: string | undefined;
  let cleaning = false;
  let autoClean = true;
  let cleanupError: string | undefined;

  function describe(cause: unknown) {
    return cause instanceof Error ? cause.message : String(cause);
  }

  let batch:
    | {
        abort: AbortController;
        drained: ReturnType<typeof Promise.withResolvers<void>>;
      }
    | undefined;

  async function run(book: CatalogBook, signal: AbortSignal) {
    try {
      const result = await options.runBook(
        book,
        (progress) => {
          active.set(book.audioPath, { book, progress });
          options.onChange?.();
        },
        signal,
      );
      // The runner resolves only after publishing the final VTT.
      booksByPath.set(book.audioPath, {
        ...book,
        processed: true,
        transcript: readTranscriptDetails(book.transcriptPath),
      });
      catalog = { books: [...booksByPath.values()] };
      if (autoClean && result?.runWorkDir && options.storage) {
        try {
          await options.storage.cleanRun(result.runWorkDir);
        } catch (cause) {
          cleanupError = `Could not clean Work for ${book.basename}: ${describe(cause)}`;
        }
      }
    } catch (cause) {
      if (signal.aborted) return;
      failures.push({
        book,
        error: describe(cause),
        logPath:
          cause instanceof Error &&
          "logPath" in cause &&
          typeof cause.logPath === "string"
            ? cause.logPath
            : undefined,
      });
    } finally {
      active.delete(book.audioPath);
      dispatch();
    }
  }

  function dispatch() {
    while (
      batch &&
      !cleaning &&
      status === "running" &&
      active.size < (options.slots ?? 1)
    ) {
      const book = waiting.values().next().value;
      if (!book) break;
      const reason = options.preflight?.();
      if (reason) {
        error = reason;
        status = active.size ? "stopping" : "stopped";
        break;
      }
      waiting.delete(book.audioPath);
      active.set(book.audioPath, { book, progress: { phase: "Probing" } });
      void run(book, batch.abort.signal);
    }
    if (!active.size) {
      status = "stopped";
      batch?.drained.resolve();
      batch = undefined;
    }
    options.onChange?.();
  }

  function stop() {
    if (status !== "running") return;
    status = active.size ? "stopping" : "stopped";
    options.onChange?.();
  }

  function enqueueStatus(book: CatalogBook, requireEbook: boolean) {
    if (!isEligible(book, requireEbook)) return "ineligible";
    if (active.has(book.audioPath)) return "already-active";
    if (waiting.has(book.audioPath)) return "already-waiting";
    return "eligible";
  }

  function eligibleBooks(audioPaths: readonly string[], requireEbook: boolean) {
    const books: CatalogBook[] = [];
    for (const path of new Set(audioPaths)) {
      const book = booksByPath.get(path);
      if (book && enqueueStatus(book, requireEbook) === "eligible") {
        books.push(book);
      }
    }
    return books;
  }

  function enqueue(audioPath: string, requireEbook = true) {
    const book = booksByPath.get(audioPath);
    if (!book) return "ineligible";
    const result = enqueueStatus(book, requireEbook);
    if (result !== "eligible") return result;
    waiting.set(audioPath, book);
    dispatch();
    return "added";
  }

  return {
    snapshot(): QueueSnapshot {
      return {
        catalog,
        status,
        waiting: [...waiting.values()],
        active: [...active.values()],
        failures: [...failures],
        error,
        cleaning,
        autoClean,
        cleanupError,
      };
    },
    enqueue,
    canRetry(index: number, requireEbook = true) {
      const path = failures[index]?.book.audioPath;
      const book = path === undefined ? undefined : booksByPath.get(path);
      return !!book && enqueueStatus(book, requireEbook) === "eligible";
    },
    retry(index: number, requireEbook = true) {
      const failure = failures[index];
      return failure
        ? enqueue(failure.book.audioPath, requireEbook)
        : "ineligible";
    },
    eligibleCount(audioPaths: readonly string[], requireEbook = true) {
      return eligibleBooks(audioPaths, requireEbook).length;
    },
    enqueueAll(audioPaths: readonly string[], requireEbook = true) {
      const books = eligibleBooks(audioPaths, requireEbook);
      for (const book of books) waiting.set(book.audioPath, book);
      if (books.length) dispatch();
      return books.length;
    },
    moveWaiting(audioPath: string, offset: -1 | 1) {
      const entries = [...waiting];
      const index = entries.findIndex(([path]) => path === audioPath);
      const entry = entries[index];
      const neighbor = entries[index + offset];
      if (!entry || !neighbor) return false;
      entries[index] = neighbor;
      entries[index + offset] = entry;
      waiting = new Map(entries);
      options.onChange?.();
      return true;
    },
    removeWaiting(audioPath: string) {
      if (waiting.delete(audioPath)) options.onChange?.();
    },
    start() {
      if (cleaning || status !== "stopped" || !waiting.size) return;
      error = undefined;
      batch = {
        abort: new AbortController(),
        drained: Promise.withResolvers<void>(),
      };
      status = "running";
      dispatch();
    },
    toggleAutoClean() {
      autoClean = !autoClean;
      options.onChange?.();
    },
    async cleanStorage(scopes: StorageScopes) {
      if (
        !options.storage ||
        active.size ||
        cleaning ||
        !(scopes.cache || scopes.work)
      ) {
        return false;
      }
      cleaning = true;
      cleanupError = undefined;
      const logs = scopes.work
        ? failures.flatMap(({ logPath }) =>
            logPath && existsSync(logPath) ? [logPath] : [],
          )
        : [];
      options.onChange?.();
      try {
        await options.storage.clean(scopes);
        return true;
      } catch (cause) {
        cleanupError = `Storage cleanup failed: ${describe(cause)}`;
        return false;
      } finally {
        const removed = new Set(logs.filter((path) => !existsSync(path)));
        for (const [index, failure] of failures.entries()) {
          if (failure.logPath && removed.has(failure.logPath)) {
            failures[index] = { ...failure, logRemoved: true };
          }
        }
        cleaning = false;
        options.onChange?.();
      }
    },
    stop,
    async cancelActive() {
      stop();
      const current = batch;
      current?.abort.abort(new Error("Transcription interrupted"));
      await current?.drained.promise;
    },
  };
}
