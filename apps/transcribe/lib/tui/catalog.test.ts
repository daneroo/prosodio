import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readCatalog, untranscribedBooks } from "./catalog.ts";

test("catalog discovers coverless M4Bs and lists ebook matches newest first", () => {
  const root = mkdtempSync(join(tmpdir(), "prosodio-catalog-"));
  try {
    const corporaDir = join(root, "audiobooks");
    const transcriptionsDir = join(root, "transcripts");
    const put = (path: string, mtime = 100) => {
      const fullPath = join(root, path);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, "");
      utimesSync(fullPath, mtime, mtime);
    };

    put("audiobooks/Author/Series/First.m4b");
    put("audiobooks/Author/Series/First.epub");
    put("audiobooks/Author/Series/New!.M4B", 200);
    put("audiobooks/Author/Series/new.EPUB");
    put("audiobooks/Author/Series/Unmatched.m4b", 300);
    put("audiobooks/Other/Unmatched.epub");
    put("audiobooks/Author/Done.m4b");
    put("audiobooks/Author/Done.epub");
    put("transcripts/Done.vtt");
    put("transcripts/First.preview.vtt");
    put("audiobooks/Author/Series/Collision.m4b");
    put("audiobooks/Author/Series/Collision.epub");
    put("audiobooks/Other/Collision.m4b");

    const catalog = readCatalog({ corporaDir, transcriptionsDir });
    expect(catalog.books).toHaveLength(6);
    expect(
      catalog.books
        .filter((book) => book.processed)
        .map((book) => book.basename),
    ).toEqual(["Done"]);
    expect(
      catalog.books
        .filter((book) => book.outputConflict)
        .map((book) => book.relativePath)
        .sort(),
    ).toEqual(["Author/Series/Collision.m4b", "Other/Collision.m4b"]);
    expect(untranscribedBooks(catalog).map((book) => book.basename)).toEqual([
      "New!",
      "First",
    ]);
    expect(
      untranscribedBooks(catalog, {
        search: "  sErIeS\tAuThOr ",
        requireEbook: false,
        sort: "filename",
      }).map((book) => book.basename),
    ).toEqual(["First", "New!", "Unmatched"]);
    expect(untranscribedBooks(catalog, { search: "SERIES missing" })).toEqual(
      [],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
