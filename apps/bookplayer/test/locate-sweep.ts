/**
 * Runs the locate sweep (docs/bookplayer/locate-sweep.md) over a set of books,
 * for locate-sweep.e2e.test.ts. It has a server and a browser of its own, and
 * computes every alignment again. The results stay apart from the ones that
 * /lab/locate shows.
 */

import { rm } from "node:fs/promises";
import { join } from "node:path";

import { alignableBooks, scanRoot } from "@prosodio/corpus";
import { chromium } from "playwright";
import type { Browser } from "playwright";
import { createServer } from "vite";

import type * as AlignmentClient from "../src/lib/alignment-client";
import { resolveConfig } from "../src/lib/config";
import type * as LocateSweep from "../src/lib/locate-sweep";
import type { BookResult, Run } from "./locate-regressions";

const APP = join(import.meta.dir, "..");
const REPO = join(APP, "..", "..");
const CACHE = join(REPO, "data", "bookplayer", "cache");
const LATEST = join(CACHE, "e2e-private.latest.json");
const ACCEPTED = join(CACHE, "e2e-private.accepted.json");
export const ORIGIN = "http://localhost:3199";

export type BookSet = "fixtures" | "private";

export interface ListedBook {
  id: string;
  name: string;
}

/** Every book of the set that has both an ebook and a transcript. */
export function listBooks(set: BookSet): Array<ListedBook> {
  const { activeRoot } = configOf(set);
  const { books, unreadableFolders } = alignableBooks(
    activeRoot,
    scanRoot(activeRoot),
  );
  if (books.length === 0 || unreadableFolders > 0) {
    throw new Error(`Can't read all ${set} books. Is their disk mounted?`);
  }
  return books.map(({ id, base }) => ({ id, name: base }));
}

function configOf(set: BookSet) {
  return resolveConfig(REPO, { ...process.env, BOOKPLAYER_ROOT: set });
}

/** With `fresh`, whatever the dev server kept from before is made again: the
 *  library index, and Vite's copy of the packages. */
export async function startServer(set: BookSet, fresh: boolean) {
  if (fresh) {
    if (await answers("http://localhost:3000")) {
      throw new Error("Stop the dev server first: its caches are made again.");
    }
    await rm(configOf(set).cacheFile, { force: true });
  }
  process.env.BOOKPLAYER_ROOT = set;
  // The sweep has no use for the audiobookshelf server.
  process.env.AUDIOBOOKSHELF_URL = "";
  const server = await createServer({
    root: APP,
    logLevel: "error",
    optimizeDeps: { force: fresh },
    // An edit during a long run must not reload anything.
    server: {
      port: Number(new URL(ORIGIN).port),
      strictPort: true,
      hmr: false,
      watch: null,
    },
  });
  return server.listen();
}

function answers(url: string): Promise<boolean> {
  return fetch(url).then(
    () => true,
    () => false,
  );
}

export function startBrowser(): Promise<Browser> {
  return chromium.launch();
}

export async function sweep(
  browser: Browser,
  book: ListedBook,
  onProgress: (text: string) => void,
): Promise<BookResult> {
  // A page of its own, so that no book leaves anything behind for the next. It
  // holds no app, only the server's origin, from which modules can load.
  const page = await browser.newPage();
  try {
    await page.exposeFunction("onProgress", onProgress);
    await page.goto(`${ORIGIN}/api/dev/memory`);
    const counts = await page.evaluate(async (id) => {
      const paths = [
        "/src/lib/alignment-client.ts",
        "/src/lib/locate-sweep.ts",
      ];
      const [client, { sweepBook }] = (await Promise.all(
        paths.map((path) => import(path)),
      )) as [typeof AlignmentClient, typeof LocateSweep];
      const show = (window as unknown as { onProgress: (t: string) => void })
        .onProgress;

      show("aligning");
      const loaded = await client.fetchComputedArtifact(id);
      if (loaded.status !== "ready") throw new Error("no alignment");
      const count = async (source: LocateSweep.SweepSource) => {
        const { totals } = await sweepBook(
          loaded.artifact,
          `/api/epub/${id}`,
          source,
          (done, total) => show(`${source} words, section ${done} of ${total}`),
        );
        return { tokens: totals.tokens, failed: totals.failed };
      };
      return { matched: await count("matched"), all: await count("all") };
    }, book.id);
    return { ...book, ...counts };
  } catch (error) {
    const nothing = { tokens: 0, failed: 0 };
    const [message] = String(error).split("\n");
    return { ...book, matched: nothing, all: nothing, error: message };
  } finally {
    await page.close();
  }
}

/** The private run that the next one is compared with. */
export async function readAccepted(): Promise<Run | null> {
  const file = Bun.file(ACCEPTED);
  return (await file.exists()) ? ((await file.json()) as Run) : null;
}

/** Saves a full private run. One that got nothing worse is accepted right away;
 *  for the others there is `bun run test:e2e:private:accept`. */
export async function save(
  books: Array<BookResult>,
  accepted: boolean,
): Promise<void> {
  const run: Run = {
    commit: (await Bun.$`git describe --always --dirty`.text()).trim(),
    finishedAt: new Date().toISOString(),
    books,
  };
  await Bun.write(LATEST, JSON.stringify(run, null, 1));
  if (accepted) await Bun.write(ACCEPTED, Bun.file(LATEST));
}
