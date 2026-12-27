import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RootSet } from "@prosodio/config";
import { makeBookId } from "@prosodio/corpus";
import { filterBySearch, listBooks, type AlignableBook } from "./books.ts";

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
  test("lists a book with its three files", () => {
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
      alignable: [
        {
          id: makeBookId("Author - Book 01"),
          root: "private",
          base: "Author - Book 01",
          vtt: join(root.transcriptionsDir, "Author - Book 01.vtt"),
          m4b: join(root.corporaDir, folder, "Author - Book 01.m4b"),
          epub: join(root.corporaDir, folder, "Author - Book 01.epub"),
          relPath: join(folder, "Author - Book 01.m4b"),
        },
      ],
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
    const { alignable, exclusions } = listBooks(root);
    expect(alignable).toEqual([]);
    expect(exclusions).toEqual([
      {
        kind: "no-epub",
        root: "private",
        base: "Audio Only",
        m4b: join(root.corporaDir, "Audio Only", "Audio Only.m4b"),
      },
      { kind: "no-m4b", root: "private", base: "Lost Book" },
      {
        kind: "no-cover",
        root: "private",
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
    expect(listBooks(root)).toMatchObject({ alignable: [], exclusions: [] });
  });

  test("a root that isn't there is reported, not scanned", () => {
    const root = makeRoot({}, []);
    rmSync(root.corporaDir, { recursive: true });
    expect(listBooks(root)).toMatchObject({ available: false, alignable: [] });
  });
});

describe("filterBySearch", () => {
  const book = (relPath: string): AlignableBook => ({
    id: relPath,
    root: "private",
    base: relPath,
    vtt: "",
    m4b: "",
    epub: "",
    relPath,
  });
  const excession = book(
    "Iain M. Banks - Culture/Iain M. Banks - Culture 05 - Excession.m4b",
  );
  const books = [excession, book("Other/Other.m4b")];

  test("every term must match, case-insensitively, over the relative path", () => {
    expect(filterBySearch(books, "culture excession")).toEqual([excession]);
    expect(filterBySearch(books, "culture zzz")).toEqual([]);
  });

  test("an empty search keeps every book", () => {
    expect(filterBySearch(books, "  ")).toEqual(books);
  });
});
