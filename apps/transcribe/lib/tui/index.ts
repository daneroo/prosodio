import { resolveRoots } from "@prosodio/config";
import { env, stdin, stdout } from "node:process";
import { emitKeypressEvents, type Key } from "node:readline";
import { REPO_ROOT } from "../config.ts";
import { readCatalog, untranscribedBooks } from "./catalog.ts";
import { createQueueController } from "./queue-controller.ts";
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
  const catalog = readCatalog(roots);
  const library = untranscribedBooks(catalog);
  const conflicts = catalog.books.filter((book) => book.outputConflict);
  const queue = createQueueController(catalog);

  let showConflicts = false;
  let selected = 0;
  let message = "";
  const visibleBooks = () => (showConflicts ? conflicts : library);

  function draw() {
    stdout.write(
      clearScreen +
        renderView({
          books: visibleBooks(),
          conflictCount: conflicts.length,
          showConflicts,
          selected,
          queue: queue.snapshot(),
          message,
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
        if ((key.ctrl && key.name === "c") || key.name === "q") {
          resolve();
          return;
        }
        message = "";
        const books = visibleBooks();
        if (key.name === "up") selected = Math.max(0, selected - 1);
        if (key.name === "down") {
          selected = Math.min(Math.max(0, books.length - 1), selected + 1);
        }
        if (key.name === "c" && conflicts.length > 0) {
          showConflicts = !showConflicts;
          selected = 0;
        }
        const book = books[selected];
        if (key.name === "return" && book && !showConflicts) {
          const result = queue.enqueue(book.audioPath);
          if (result === "added")
            message = `${book.basename} added to the queue`;
          if (result === "already-waiting") message = "Already waiting";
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
