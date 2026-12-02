import { resolveRoots } from "@prosodio/config";
import { env, stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { config, REPO_ROOT } from "../config.ts";
import { readCatalog, untranscribedBooks, type Catalog } from "./catalog.ts";
import { createQueueController } from "./queue-controller.ts";
import { checkBookRunner, createBookRunner } from "./book-runner.ts";
import { renderView } from "./view.ts";
import {
  createStorage,
  type StoragePreview,
  type StorageScopes,
} from "./storage.ts";

const enterScreen = "\x1b[?1049h\x1b[?25l";
const leaveScreen = "\x1b[?25h\x1b[?1049l";
const clearScreen = "\x1b[H\x1b[2J";

export async function runTui(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error("The transcription TUI requires an interactive terminal");
  }

  const roots = resolveRoots(REPO_ROOT, env).find(
    (root) => root.name === "private",
  );
  if (!roots) throw new Error("Private audiobook root is not configured");
  const storage = createStorage({
    cacheDir: config.cacheDir,
    workDir: config.workDir,
    protectedRoots: [roots.corporaDir, roots.transcriptionsDir],
  });
  const queue = createQueueController(readCatalog(roots), {
    preflight: () => checkBookRunner(roots.transcriptionsDir),
    runBook: createBookRunner(),
    storage,
    onChange: onQueueChange,
  });

  let libraryView: "untranscribed" | "processed" | "conflicts" =
    "untranscribed";
  let showFailures = false;
  let selected = 0;
  let waitingSelected = 0;
  let focus: "library" | "search" | "queue" = "library";
  let search = "";
  let requireEbook = true;
  let sort: "newest" | "filename" = "newest";
  let message = "";
  let interruptArmed = false;
  let exiting = false;
  let storagePreview: StoragePreview | undefined;
  let storageError: string | undefined;
  let storageTask: Promise<void> | undefined;
  let cleanupScopes: StorageScopes | undefined;
  let hadActiveJobs = false;
  let cachedCatalog: Catalog | undefined;
  let cachedViewKey = "";
  let cachedBooks: Catalog["books"] = [];
  const visibleBooks = (catalog: Catalog) => {
    const viewKey = JSON.stringify([libraryView, search, requireEbook, sort]);
    if (catalog === cachedCatalog && viewKey === cachedViewKey)
      return cachedBooks;
    cachedBooks =
      libraryView === "untranscribed"
        ? untranscribedBooks(catalog, { search, requireEbook, sort })
        : catalog.books.filter((book) =>
            libraryView === "processed" ? book.processed : book.outputConflict,
          );
    cachedCatalog = catalog;
    cachedViewKey = viewKey;
    return cachedBooks;
  };

  async function readStorage() {
    try {
      storagePreview = await storage.preview();
      storageError = undefined;
    } catch (cause) {
      storagePreview = undefined;
      storageError = `Could not read storage usage: ${cause instanceof Error ? cause.message : String(cause)}`;
    }
  }

  function trackStorage(task: Promise<void>) {
    storageTask = task.finally(() => {
      storageTask = undefined;
      if (!exiting) draw();
    });
  }

  function onQueueChange() {
    const active = queue.snapshot().active.length > 0;
    if (hadActiveJobs && !active && !storageTask && !exiting) {
      trackStorage(readStorage());
    }
    hadActiveJobs = active;
    if (!exiting) draw();
  }

  await readStorage();
  if (
    storagePreview &&
    (storagePreview.cache.count || storagePreview.work.count)
  ) {
    message = "Temporary storage is available to clean";
  }

  function draw() {
    const snapshot = queue.snapshot();
    if (!snapshot.active.length) interruptArmed = false;
    const books = visibleBooks(snapshot.catalog);
    const count = showFailures ? snapshot.failures.length : books.length;
    selected = Math.min(selected, Math.max(0, count - 1));
    waitingSelected = Math.min(
      waitingSelected,
      Math.max(0, snapshot.waiting.length - 1),
    );
    stdout.write(
      clearScreen +
        renderView({
          books,
          conflictCount: snapshot.catalog.books.filter(
            (book) => book.outputConflict,
          ).length,
          libraryView,
          showFailures,
          canRetry: showFailures && queue.canRetry(selected, requireEbook),
          selected,
          waitingSelected,
          focus,
          search,
          requireEbook,
          sort,
          eligibleCount:
            !showFailures && libraryView === "untranscribed"
              ? queue.eligibleCount(
                  books.map((book) => book.audioPath),
                  requireEbook,
                )
              : 0,
          queue: snapshot,
          message: interruptArmed
            ? "Press Ctrl+C again to interrupt and exit"
            : [snapshot.cleanupError, snapshot.error, storageError, message]
                .filter(Boolean)
                .join(" · "),
          rows: stdout.rows || 24,
          columns: stdout.columns || 80,
          storage: storagePreview,
          storageBusy: !!storageTask,
          cleanupScopes,
        }),
    );
  }

  const wasRaw = stdin.isRaw;
  let runCleanup: (() => void) | undefined;
  await new Promise<void>((resolve, reject) => {
    function exit() {
      exiting = true;
      resolve();
    }

    function onKey(text: string | undefined, key: Key) {
      if (exiting) return;
      try {
        message = "";
        const snapshot = queue.snapshot();
        if (snapshot.cleaning) return;
        if (
          (key.ctrl && key.name === "c") ||
          (focus !== "search" && key.name === "q")
        ) {
          if (!snapshot.active.length || (key.ctrl && interruptArmed)) {
            exit();
          } else if (key.ctrl) {
            interruptArmed = true;
            queue.stop();
            draw();
          } else {
            message = "Quit when active work finishes";
            draw();
          }
          return;
        }
        if (cleanupScopes) {
          if (key.name === "escape") cleanupScopes = undefined;
          else if (key.name === "c") cleanupScopes.cache = !cleanupScopes.cache;
          else if (key.name === "w") cleanupScopes.work = !cleanupScopes.work;
          else if (
            key.name === "return" &&
            !storageTask &&
            storagePreview &&
            (cleanupScopes.cache || cleanupScopes.work)
          ) {
            const scopes = cleanupScopes;
            cleanupScopes = undefined;
            trackStorage(
              queue.cleanStorage(scopes).then(async (cleaned) => {
                if (cleaned) message = "Selected storage cleaned";
                await readStorage();
              }),
            );
          }
          draw();
          return;
        }
        if (focus === "search") {
          if (key.name === "return" || key.name === "escape") {
            focus = "library";
          } else if (key.name === "backspace") {
            search = [...search].slice(0, -1).join("");
          } else if (text && !key.ctrl && !key.meta && !/\p{Cc}/u.test(text)) {
            search += text;
          }
          selected = 0;
          draw();
          return;
        }
        if (key.name === "x") {
          if (snapshot.active.length) {
            message = "Clean all when active jobs finish";
          } else {
            cleanupScopes = { cache: true, work: true };
            if (!storageTask) trackStorage(readStorage());
          }
          draw();
          return;
        }
        if (key.name === "t") {
          queue.toggleAutoClean();
          return;
        }
        if (key.name === "tab") {
          focus = focus === "queue" ? "library" : "queue";
          draw();
          return;
        }
        if (key.name === "s") {
          if (snapshot.status === "running") queue.stop();
          else queue.start();
          return;
        }
        if (key.name === "f") {
          showFailures = !showFailures;
          focus = "library";
          selected = 0;
          draw();
          return;
        }
        if (focus === "queue") {
          const book = snapshot.waiting[waitingSelected];
          if (key.name === "up")
            waitingSelected = Math.max(0, waitingSelected - 1);
          if (key.name === "down") waitingSelected++;
          if (book && (text === "+" || text === "=" || text === "-")) {
            const offset = text === "-" ? 1 : -1;
            if (queue.moveWaiting(book.audioPath, offset))
              waitingSelected += offset;
          }
          if (book && (key.name === "delete" || key.name === "backspace")) {
            queue.removeWaiting(book.audioPath);
          }
          draw();
          return;
        }
        if (showFailures) {
          if (key.name === "up") selected = Math.max(0, selected - 1);
          if (key.name === "down") selected++;
          if (key.name === "return" && queue.canRetry(selected, requireEbook)) {
            queue.retry(selected, requireEbook);
            message = "Retry added to the queue";
          }
          draw();
          return;
        }
        const books = visibleBooks(snapshot.catalog);
        if (key.name === "up") selected = Math.max(0, selected - 1);
        if (key.name === "down") {
          selected = Math.min(Math.max(0, books.length - 1), selected + 1);
        }
        if (key.name === "p" && libraryView !== "conflicts") {
          libraryView =
            libraryView === "processed" ? "untranscribed" : "processed";
          selected = 0;
          draw();
          return;
        }
        if (
          key.name === "c" &&
          libraryView !== "processed" &&
          snapshot.catalog.books.some((book) => book.outputConflict)
        ) {
          libraryView =
            libraryView === "conflicts" ? "untranscribed" : "conflicts";
          selected = 0;
          draw();
          return;
        }
        if (libraryView !== "untranscribed") {
          draw();
          return;
        }
        if (text === "/") focus = "search";
        if (key.name === "e") {
          requireEbook = !requireEbook;
          selected = 0;
        }
        if (key.name === "o") {
          sort = sort === "newest" ? "filename" : "newest";
          selected = 0;
        }
        if (key.name === "a") {
          const count = queue.enqueueAll(
            books.map((book) => book.audioPath),
            requireEbook,
          );
          message = `Added ${count} to the queue`;
        }
        const book = books[selected];
        if (key.name === "return" && book) {
          const result = queue.enqueue(book.audioPath, requireEbook);
          if (result === "added")
            message = `${book.basename} added to the queue`;
          if (result === "already-waiting") message = "Already waiting";
          if (result === "already-active") message = "Already active";
          if (result === "ineligible") message = "This book cannot be queued";
        }
        draw();
      } catch (error) {
        reject(error);
      }
    }

    function onResize() {
      try {
        draw();
      } catch (error) {
        reject(error);
      }
    }

    function cleanup() {
      stdout.off("resize", onResize);
      stdin.off("keypress", onKey);
      stdin.off("end", exit);
      stdin.pause();
      stdin.setRawMode(wasRaw);
      stdout.write(leaveScreen);
    }

    // Register cleanup before entering raw mode or switching screens.
    runCleanup = cleanup;
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on("keypress", onKey);
    stdin.once("end", exit);
    stdout.on("resize", onResize);
    stdout.write(enterScreen);
    draw();
    stdin.resume();
  }).finally(async () => {
    exiting = true;
    try {
      await queue.cancelActive();
      await storageTask;
    } finally {
      runCleanup?.();
    }
  });
}
