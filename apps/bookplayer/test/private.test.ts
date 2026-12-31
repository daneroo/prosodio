/**
 * `bun run ci:private`: could the player find every word of every private book?
 * Slow, and it needs the private books, so a plain `bun test` skips it.
 *
 * - One book, or a few: `bun run ci:private -t "parable"`
 * - In a window you can watch: `WATCH=1 bun run ci:private`
 *
 * A book fails when it got worse than in the last accepted run.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { Browser } from "playwright";
import type { ViteDevServer } from "vite";

import { openBoard } from "./private-board";
import {
  listBooks,
  readAccepted,
  save,
  startBrowser,
  startServer,
  sweep,
} from "./private-books";
import { worse } from "./private-regressions";
import type { BookResult } from "./private-regressions";

const enabled = Boolean(process.env.RUN_PRIVATE_TESTS);
const books = enabled ? listBooks() : [];
const accepted = enabled ? await readAccepted() : null;
const before = new Map(accepted?.books.map((book) => [book.id, book]));

const START_MS = 60_000;
const BOOK_MS = 10 * 60_000;
const NEVER_MS = 24 * 60 * 60_000;

describe.skipIf(!enabled)("private books", () => {
  const results: Array<BookResult> = [];
  let anyWorse = false;
  let server: ViteDevServer;
  let browser: Browser;
  let board: Awaited<ReturnType<typeof openBoard>> | undefined;

  beforeAll(async () => {
    server = await startServer();
    browser = await startBrowser();
    if (process.env.WATCH) board = await openBoard(books.length);
  }, START_MS);

  afterAll(async () => {
    // Some of the books, picked with -t, say nothing about the others.
    if (results.length === books.length) await save(results, !anyWorse);
    await browser.close();
    await server.close();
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
      const result = await sweep(browser, book, (text) =>
        board?.progress(book.name, text),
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
