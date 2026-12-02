import { resolveRoots } from "@prosodio/config";
import { env, stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { REPO_ROOT } from "../config.ts";
import { readCatalog, untranscribedBooks } from "./catalog.ts";
import { createQueueController } from "./queue-controller.ts";
import { createBookRunner } from "./book-runner.ts";
import { renderView } from "./view.ts";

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
  const queue = createQueueController(readCatalog(roots), {
    runBook: createBookRunner(),
    onChange: draw,
  });

  let showConflicts = false;
  let selected = 0;
  let message = "";
  const visibleBooks = () => {
    const { catalog } = queue.snapshot();
    return showConflicts
      ? catalog.books.filter((book) => book.outputConflict)
      : untranscribedBooks(catalog);
  };

  function draw() {
    const snapshot = queue.snapshot();
    const books = visibleBooks();
    selected = Math.min(selected, Math.max(0, books.length - 1));
    stdout.write(
      clearScreen +
        renderView({
          books,
          conflictCount: snapshot.catalog.books.filter(
            (book) => book.outputConflict,
          ).length,
          showConflicts,
          selected,
          queue: snapshot,
          message: snapshot.error ?? message,
          rows: stdout.rows || 24,
          columns: stdout.columns || 80,
        }),
    );
  }

  const wasRaw = stdin.isRaw;
  let runCleanup: (() => void) | undefined;
  await new Promise<void>((resolve, reject) => {
    function onKey(_text: string | undefined, key: Key) {
      try {
        message = "";
        const snapshot = queue.snapshot();
        if ((key.ctrl && key.name === "c") || key.name === "q") {
          if (!snapshot.active.length) resolve();
          else {
            if (key.ctrl) queue.stop();
            message = "Quit when active work finishes";
            draw();
          }
          return;
        }
        if (key.name === "s") {
          if (snapshot.status === "running") queue.stop();
          else queue.start();
          return;
        }
        const books = visibleBooks();
        if (key.name === "up") selected = Math.max(0, selected - 1);
        if (key.name === "down") {
          selected = Math.min(Math.max(0, books.length - 1), selected + 1);
        }
        if (
          key.name === "c" &&
          snapshot.catalog.books.some((book) => book.outputConflict)
        ) {
          showConflicts = !showConflicts;
          selected = 0;
        }
        const book = books[selected];
        if (key.name === "return" && book && !showConflicts) {
          const result = queue.enqueue(book.audioPath);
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
      stdin.off("end", resolve);
      stdin.pause();
      stdin.setRawMode(wasRaw);
      stdout.write(leaveScreen);
    }

    // Register cleanup before entering raw mode or switching screens.
    runCleanup = cleanup;
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    stdin.on("keypress", onKey);
    stdin.once("end", resolve);
    stdout.on("resize", onResize);
    stdout.write(enterScreen);
    draw();
    stdin.resume();
  }).finally(() => runCleanup?.());
}
