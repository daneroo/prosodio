import { expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishFile } from "./publication.ts";

test("an interrupted write leaves the published name missing or complete", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prosodio-publish-"));
  try {
    for (const previous of [undefined, "previous complete entry"]) {
      const path = join(dir, "Book.vtt");
      if (previous) await writeFile(path, previous);
      const abort = new AbortController();
      const attempt = publishFile(
        path,
        async (temporary) => {
          await writeFile(temporary, "partial");
          expect(
            (await readdir(dir)).filter((name) => name.endsWith(".vtt")),
          ).toEqual(previous ? ["Book.vtt"] : []);
          if (previous) expect(await readFile(path, "utf8")).toBe(previous);
          abort.abort(new Error("interrupted"));
        },
        abort.signal,
      );
      await expect(attempt).rejects.toThrow("interrupted");
      expect(await readdir(dir)).toEqual(previous ? ["Book.vtt"] : []);
      if (previous) expect(await readFile(path, "utf8")).toBe(previous);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
