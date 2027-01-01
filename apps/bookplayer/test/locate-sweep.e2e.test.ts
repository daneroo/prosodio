/**
 * Could the player find every word of every book? One check, two sets of books:
 *
 * - `bun run test:e2e`: the fixtures. They have to be clean.
 * - `bun run test:e2e:private`: every private book. A book fails when it got
 *   worse than in the last accepted run.
 *
 * When to run which, and how to run a few books or watch: docs/workspace.md.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Browser } from "playwright";
import type { ViteDevServer } from "vite";

import { openBoard } from "./locate-board";
import { worse } from "./locate-regressions";
import type { BookResult } from "./locate-regressions";
import {
  listBooks,
  ORIGIN,
  readAccepted,
  save,
  startBrowser,
  startServer,
  sweep,
} from "./locate-sweep";
import type { BookSet } from "./locate-sweep";

const START_MS = 120_000;
const BOOK_MS = 10 * 60_000;
const NEVER_MS = 24 * 60 * 60_000;

await sweepTests("fixtures", process.env.RUN_E2E_TESTS);
await sweepTests("private", process.env.RUN_E2E_PRIVATE_TESTS);

async function sweepTests(set: BookSet, enabled: string | undefined) {
  const isPrivate = set === "private";
  const books = enabled ? listBooks(set) : [];
  const accepted = enabled && isPrivate ? await readAccepted() : null;
  const before = new Map(accepted?.books.map((book) => [book.id, book]));

  describe.skipIf(!enabled)(`locate sweep, ${set} books`, () => {
    const results: Array<BookResult> = [];
    let anyWorse = false;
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
      if (isPrivate && full) await save(results, !anyWorse);
      await browser?.close();
      await server?.close();
      await board?.closed();
    }, NEVER_MS);

    test("no accepted book has disappeared", () => {
      const now = new Set(books.map(({ id }) => id));
      const gone = [...before.values()].filter(({ id }) => !now.has(id));
      anyWorse ||= gone.length > 0;
      expect(gone.map(({ name }) => name)).toEqual([]);
    });

    test.concurrent.each(books)(
      "$name",
      async (book) => {
        if (!browser) throw new Error("The server did not start.");
        const result = await sweep(browser, book, (text) =>
          board?.progress(book.id, text),
        );
        results.push(result);
        board?.finish(result);
        const problems = worse(before.get(book.id), result);
        anyWorse ||= problems.length > 0;
        expect(problems).toEqual([]);
      },
      BOOK_MS,
    );
  });
}
