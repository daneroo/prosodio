/**
 * Could the player find every word of every book? One check, two sets of books:
 *
 * - `bun run test:e2e`: the fixtures.
 * - `bun run test:e2e:private`: every private book.
 *
 * When to run which, and how to run a few books or watch: docs/workspace.md.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Browser } from "playwright";
import type { ViteDevServer } from "vite";

import { openBoard } from "./locate-board";
import {
  listBooks,
  ORIGIN,
  save,
  startBrowser,
  startServer,
  sweep,
} from "./locate-sweep";
import type { BookResult, BookSet } from "./locate-sweep";

const START_MS = 120_000;
const BOOK_MS = 10 * 60_000;
const NEVER_MS = 24 * 60 * 60_000;

await sweepTests("fixtures", process.env.RUN_E2E_TESTS);
await sweepTests("private", process.env.RUN_E2E_PRIVATE_TESTS);

async function sweepTests(set: BookSet, enabled: string | undefined) {
  const isPrivate = set === "private";
  const books = enabled ? listBooks(set) : [];

  describe.skipIf(!enabled)(`locate sweep, ${set} books`, () => {
    const results: Array<BookResult> = [];
    let server: ViteDevServer | undefined;
    let browser: Browser | undefined;
    let board: Awaited<ReturnType<typeof openBoard>> | undefined;

    beforeAll(async () => {
      server = await startServer(set, isPrivate);
      browser = await startBrowser();
      if (isPrivate && !process.env.HEADLESS) {
        board = await openBoard(set, books, ORIGIN);
      }
    }, START_MS);

    afterAll(async () => {
      // Some of the books, picked with -t, say nothing about the others.
      const full = results.length === books.length;
      if (isPrivate && full) await save(results);
      await browser?.close();
      await server?.close();
      await board?.closed();
    }, NEVER_MS);

    test.concurrent.each(books)(
      "$name",
      async (book) => {
        if (!browser) throw new Error("The server did not start.");
        const result = await sweep(browser, book, (text) =>
          board?.progress(book.id, text),
        );
        results.push(result);
        board?.finish(result);
        expect(result.error).toBeUndefined();
        expect({
          matchedNotFound: result.matched.failed,
          allNotFound: result.all.failed,
        }).toEqual({ matchedNotFound: 0, allNotFound: 0 });
      },
      BOOK_MS,
    );
  });
}
