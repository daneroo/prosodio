import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeAtomically } from "./publish.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "publish-test-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Writes half the content, then fails like a cut-short copy. */
async function failingWrite(tmp: string): Promise<void> {
  await writeFile(tmp, "partial");
  throw new Error("disk full");
}

test("a completed write replaces the destination", async () => {
  const dest = join(dir, "book.vtt");
  await writeFile(dest, "old");

  await writeAtomically(dest, (tmp) => writeFile(tmp, "new"));

  expect(await readFile(dest, "utf-8")).toBe("new");
  expect(readdirSync(dir)).toEqual(["book.vtt"]);
});

test("a failed write keeps the previous destination", async () => {
  const dest = join(dir, "book.vtt");
  await writeFile(dest, "old");

  await expect(writeAtomically(dest, failingWrite)).rejects.toThrow(
    "disk full",
  );

  expect(await readFile(dest, "utf-8")).toBe("old");
  expect(readdirSync(dir)).toEqual(["book.vtt"]);
});

test("a failed write leaves no destination", async () => {
  const dest = join(dir, "book.wav");

  await expect(writeAtomically(dest, failingWrite)).rejects.toThrow(
    "disk full",
  );

  expect(existsSync(dest)).toBe(false);
  expect(readdirSync(dir)).toEqual([]);
});
