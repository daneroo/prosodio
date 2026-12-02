import type { BookProgress, ProgressSink } from "../progress.ts";
import { isEligible, type Catalog, type CatalogBook } from "./catalog.ts";

interface ActiveBook {
  progress: BookProgress;
  book: CatalogBook;
}

export interface QueueSnapshot {
  catalog: Catalog;
  status: "stopped" | "running" | "stopping";
  waiting: readonly CatalogBook[];
  active: readonly ActiveBook[];
  error?: string;
}

interface QueueOptions {
  slots?: 1 | 2;
  runBook(book: CatalogBook, report: ProgressSink): Promise<void>;
  onChange?(): void;
}

export function createQueueController(catalog: Catalog, options: QueueOptions) {
  const booksByPath = new Map(
    catalog.books.map((book) => [book.audioPath, book]),
  );
  const waiting = new Map<string, CatalogBook>();
  const active = new Map<string, ActiveBook>();
  let status: QueueSnapshot["status"] = "stopped";
  let error: string | undefined;

  async function run(book: CatalogBook) {
    try {
      await options.runBook(book, (progress) => {
        active.set(book.audioPath, { book, progress });
        options.onChange?.();
      });
      // The runner resolves only after publishing the final VTT.
      booksByPath.set(book.audioPath, { ...book, processed: true });
      catalog = { books: [...booksByPath.values()] };
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      stop();
    } finally {
      active.delete(book.audioPath);
      dispatch();
    }
  }

  function dispatch() {
    while (status === "running" && active.size < (options.slots ?? 1)) {
      const book = waiting.values().next().value;
      if (!book) break;
      waiting.delete(book.audioPath);
      active.set(book.audioPath, { book, progress: { phase: "Probing" } });
      void run(book);
    }
    if (!active.size) status = "stopped";
    options.onChange?.();
  }

  function stop() {
    if (status !== "running") return;
    status = active.size ? "stopping" : "stopped";
    options.onChange?.();
  }

  return {
    snapshot(): QueueSnapshot {
      return {
        catalog,
        status,
        waiting: [...waiting.values()],
        active: [...active.values()],
        error,
      };
    },
    enqueue(audioPath: string) {
      const book = booksByPath.get(audioPath);
      if (!book || !isEligible(book)) return "ineligible";
      if (active.has(audioPath)) return "already-active";
      if (waiting.has(audioPath)) return "already-waiting";
      waiting.set(audioPath, book);
      dispatch();
      return "added";
    },
    start() {
      if (status !== "stopped" || !waiting.size) return;
      error = undefined;
      status = "running";
      dispatch();
    },
    stop,
  };
}
