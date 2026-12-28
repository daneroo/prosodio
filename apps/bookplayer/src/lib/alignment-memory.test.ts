import { afterEach, describe, expect, test } from "bun:test";
import {
  copyFileSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { computeAlignment, encodeAlignment } from "./alignment-bytes.ts";
import { createAlignmentMemory } from "./alignment-memory.ts";
import type { AlignmentBytes, AlignmentSource } from "./alignment-bytes.ts";

const tempDirs: Array<string> = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true });
});

/** A book with real files, whose dates the memory reads. */
function fakeBook(base: string): AlignmentSource {
  const dir = mkdtempSync(join(tmpdir(), "bookplayer-alignment-"));
  tempDirs.push(dir);
  const vttPath = join(dir, `${base}.vtt`);
  const epubPath = join(dir, `${base}.epub`);
  writeFileSync(vttPath, "WEBVTT\n");
  writeFileSync(epubPath, "fake epub bytes");
  return { bookId: `id-${base}`, root: "fixtures", base, vttPath, epubPath };
}

/** A memory whose computations are recorded and never the same twice. */
function countingMemory(size: number) {
  const computed: Array<string> = [];
  const lines: Array<string> = [];
  const read = createAlignmentMemory({
    size,
    compute: async (source) => {
      computed.push(source.base);
      return encodeAlignment(`${source.base} #${computed.length}`);
    },
    log: (line) => lines.push(line),
  });
  return { read, computed, lines };
}

function setDate(path: string, date: string): void {
  utimesSync(path, new Date(date), new Date(date));
}

describe("createAlignmentMemory", () => {
  test("computes a book once and remembers it", async () => {
    const { read, computed } = countingMemory(2);
    const a = fakeBook("a");
    const first = await read(a);
    expect(await read(a)).toBe(first);
    expect(computed).toEqual(["a"]);
  });

  test.each(["vttPath", "epubPath"] as const)(
    "a new date on %s computes again, and replaces the old entry",
    async (file) => {
      const { read, computed, lines } = countingMemory(5);
      const a = fakeBook("a");
      const first = await read(a);
      setDate(a[file], "2020-01-02T03:04:05Z");
      const second = await read(a);
      expect(second.etag).not.toBe(first.etag);
      expect(await read(a)).toBe(second);
      expect(computed).toEqual(["a", "a"]);
      expect(lines.at(-1)).toContain("; 1 held,");
    },
  );

  describe.each(["vttPath", "epubPath"] as const)(
    "another file as %s, with the same dates",
    (file) => {
      const date = "2020-01-02T03:04:05Z";

      /** The same book twice, the second time with another file. */
      function rescannedBook(): [AlignmentSource, AlignmentSource] {
        const before = fakeBook("a");
        const after = { ...before, [file]: fakeBook("other")[file] };
        for (const source of [before, after]) {
          setDate(source.vttPath, date);
          setDate(source.epubPath, date);
        }
        return [before, after];
      }

      test("computes again, and replaces the old entry", async () => {
        const { read, computed, lines } = countingMemory(5);
        const [before, after] = rescannedBook();
        const first = await read(before);
        const second = await read(after);
        expect(second.etag).not.toBe(first.etag);
        expect(await read(after)).toBe(second);
        expect(computed).toEqual(["a", "a"]);
        expect(lines.at(-1)).toContain("; 1 held,");
        expect(lines.join()).not.toContain(tmpdir());
      });

      test.each([0, 2])(
        "size %p: does not share a computation under way",
        async (size) => {
          const { read, computed } = countingMemory(size);
          const [before, after] = rescannedBook();
          const [first, second] = await Promise.all([
            read(before),
            read(after),
          ]);
          expect(second.etag).not.toBe(first.etag);
          expect(computed).toEqual(["a", "a"]);
        },
      );
    },
  );

  test("drops the book used longest ago", async () => {
    const { read, computed } = countingMemory(2);
    const [a, b, c] = [fakeBook("a"), fakeBook("b"), fakeBook("c")];
    await read(a);
    await read(b);
    await read(a); // b is now the one used longest ago
    await read(c);
    await read(a);
    expect(computed).toEqual(["a", "b", "c"]);
    await read(b);
    expect(computed).toEqual(["a", "b", "c", "b"]);
  });

  test("size 0 remembers nothing", async () => {
    const { read, computed, lines } = countingMemory(0);
    const a = fakeBook("a");
    await read(a);
    await read(a);
    expect(computed).toEqual(["a", "a"]);
    expect(lines.at(-1)).toContain("; 0 held, 0.0 MB");
  });

  test.each([0, 2])(
    "size %p: requests at the same time share one computation",
    async (size) => {
      const { read, computed } = countingMemory(size);
      const a = fakeBook("a");
      const [first, second] = await Promise.all([read(a), read(a)]);
      expect(second).toBe(first);
      expect(computed).toEqual(["a"]);
    },
  );

  test("a request after a date change does not join the older computation", async () => {
    const pending: Array<(alignment: AlignmentBytes) => void> = [];
    const read = createAlignmentMemory({
      size: 2,
      compute: () => new Promise((resolve) => pending.push(resolve)),
      log: () => {},
    });
    const a = fakeBook("a");
    const older = read(a);
    setDate(a.vttPath, "2020-01-02T03:04:05Z");
    const newer = read(a);
    expect(pending).toHaveLength(2);
    pending[0]!(encodeAlignment("older"));
    pending[1]!(encodeAlignment("newer"));
    expect((await newer).etag).toBe(encodeAlignment("newer").etag);
    expect((await older).etag).toBe(encodeAlignment("older").etag);
    expect((await read(a)).etag).toBe(encodeAlignment("newer").etag);
  });

  test("a failed computation is not remembered", async () => {
    let calls = 0;
    const read = createAlignmentMemory({
      size: 2,
      compute: async () => {
        calls++;
        if (calls === 1) throw new Error("unreadable epub");
        return encodeAlignment("ok");
      },
      log: () => {},
    });
    const a = fakeBook("a");
    await expect(read(a)).rejects.toThrow("unreadable epub");
    expect((await read(a)).etag).toBe(encodeAlignment("ok").etag);
  });

  test("logs each use: the book, how, its size, and what is held", async () => {
    const lines: Array<string> = [];
    const megabytes = (n: number): AlignmentBytes => ({
      gzip: new Uint8Array(n * 1024 ** 2),
      etag: "",
    });
    const read = createAlignmentMemory({
      size: 2,
      compute: async ({ base }) => megabytes(base === "a" ? 1 : 2),
      log: (line) => lines.push(line.replace(/\d+ms/, "Nms")),
    });
    const [a, b] = [fakeBook("a"), fakeBook("b")];
    await read(a);
    await read(b);
    await Promise.all([read(a), read(b)]);
    expect(lines).toEqual([
      "[alignment] a: computed in Nms, 1.0 MB; 1 held, 1.0 MB",
      "[alignment] b: computed in Nms, 2.0 MB; 2 held, 3.0 MB",
      "[alignment] a: remembered, 1.0 MB; 2 held, 3.0 MB",
      "[alignment] b: remembered, 2.0 MB; 2 held, 3.0 MB",
    ]);
  });
});

describe("computeAlignment", () => {
  test("the same files give the same tag, a changed transcript another", async () => {
    const fixtures = join(import.meta.dir, "../../../../fixtures");
    const book = "Lewis Carroll - Alices Adventures in Wonderland";
    const source = fakeBook("alice");
    copyFileSync(
      join(fixtures, "transcriptions", `${book}.vtt`),
      source.vttPath,
    );
    copyFileSync(
      join(fixtures, "audiobooks", book, `${book}.epub`),
      source.epubPath,
    );

    const first = await computeAlignment(source);
    setDate(source.vttPath, "2020-01-02T03:04:05Z");
    expect((await computeAlignment(source)).etag).toBe(first.etag);

    const artifact = JSON.parse(
      Buffer.from(Bun.gunzipSync(first.gzip)).toString(),
    ) as { source: { root: string; base: string } };
    expect(artifact.source).toMatchObject({ root: "fixtures", base: "alice" });

    writeFileSync(
      source.vttPath,
      "WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nAlice was beginning\n",
    );
    expect((await computeAlignment(source)).etag).not.toBe(first.etag);
  });
});
