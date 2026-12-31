import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RootSet } from "@prosodio/config";
import { makeBookId } from "@prosodio/corpus";

import { listBooks } from "./books.ts";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A root holding these files: folder -> names, and transcripts by name. */
function makeRoot(
  folders: Record<string, string[]>,
  transcripts: string[],
): RootSet {
  const base = mkdtempSync(join(tmpdir(), "align-books-"));
  tempDirs.push(base);
  const root: RootSet = {
    name: "private",
    corporaDir: join(base, "audiobooks"),
    transcriptionsDir: join(base, "transcriptions"),
  };
  mkdirSync(root.corporaDir);
  mkdirSync(root.transcriptionsDir);
  for (const [folder, names] of Object.entries(folders)) {
    const dir = join(root.corporaDir, folder);
    mkdirSync(dir, { recursive: true });
    for (const name of names) writeFileSync(join(dir, name), "");
  }
  for (const name of transcripts) {
    writeFileSync(join(root.transcriptionsDir, `${name}.vtt`), "WEBVTT");
  }
  return root;
}

describe("listBooks", () => {
  test("lists a book with its transcript and EPUB", () => {
    const folder = join("Author - Series", "Author - Book 01");
    const root = makeRoot(
      {
        [folder]: [
          "Author - Book 01.m4b",
          "Author - Book 01.epub",
          "cover.jpg",
        ],
      },
      ["Author - Book 01"],
    );
    expect(listBooks(root)).toEqual({
      root,
      available: true,
      books: [
        {
          id: makeBookId("Author - Book 01"),
          base: "Author - Book 01",
          vttPath: join(root.transcriptionsDir, "Author - Book 01.vtt"),
          epubPath: join(root.corporaDir, folder, "Author - Book 01.epub"),
        },
      ],
      unreadableFolders: 0,
      total: 1,
      exclusions: [],
    });
  });

  test("lists what can't be aligned, with the reason", () => {
    const root = makeRoot(
      {
        "Audio Only": ["Audio Only.m4b", "cover.jpg"],
        "No Cover": ["No Cover.m4b", "No Cover.epub"],
      },
      ["Audio Only", "No Cover", "Lost Book"],
    );
    const { books, exclusions } = listBooks(root);
    expect(books).toEqual([]);
    expect(exclusions).toEqual([
      {
        kind: "no-epub",
        base: "Audio Only",
        m4b: join(root.corporaDir, "Audio Only", "Audio Only.m4b"),
      },
      { kind: "no-m4b", base: "Lost Book" },
      {
        kind: "no-cover",
        base: "No Cover",
        detail: expect.stringContaining("no cover") as string,
      },
    ]);
  });

  test("a book without a transcript is in neither list, nor is a stray file", () => {
    const root = makeRoot(
      { Book: ["Book.m4b", "Book.epub", "cover.jpg", "notes.txt"] },
      [],
    );
    expect(listBooks(root)).toMatchObject({ books: [], exclusions: [] });
  });

  test("a root that isn't there is reported, not scanned", () => {
    const root = makeRoot({}, []);
    rmSync(root.corporaDir, { recursive: true });
    expect(listBooks(root)).toMatchObject({ available: false, books: [] });
  });

  test("a folder that can't be read is counted, and listed with the reason", () => {
    const root = makeRoot(
      {
        Open: ["Open.m4b", "Open.epub", "cover.jpg"],
        Closed: ["Closed.m4b", "Closed.epub", "cover.jpg"],
      },
      ["Open", "Closed"],
    );
    const closed = join(root.corporaDir, "Closed");
    chmodSync(closed, 0o000);
    try {
      // Searching doesn't hide it.
      const list = listBooks(root, "open");
      expect(list).toMatchObject({ total: 1, unreadableFolders: 1 });
      expect(list.exclusions).toContainEqual({
        kind: "unreadable-dir",
        base: "Closed",
        detail: expect.stringContaining("unreadable") as string,
      });
    } finally {
      chmodSync(closed, 0o755);
    }
  });
});

describe("searching", () => {
  const book = (name: string) => [`${name}.m4b`, `${name}.epub`, "cover.jpg"];
  const lantern = "Ada Example - Harbor 05 - Paper Lantern";
  const search = (text: string) => {
    const root = makeRoot(
      {
        [join("Ada Example - Harbor", lantern)]: book(lantern),
        Other: book("Other"),
      },
      [lantern, "Other"],
    );
    const { books, total } = listBooks(root, text);
    expect(total).toBe(2);
    return books.map(({ base }) => base);
  };

  test("every word must match, whatever the case, folders included", () => {
    expect(search("harbor lantern")).toEqual([lantern]);
    expect(search("harbor zzz")).toEqual([]);
  });

  test("an empty search keeps every book", () => {
    expect(search("  ")).toEqual([lantern, "Other"]);
  });
});
