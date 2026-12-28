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

import { alignableBooks } from "./alignable.ts";
import { makeBookId, scanRoot } from "./scan.ts";

const tempDirs: Array<string> = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** A root holding these files (folder -> names) and transcripts. */
function makeRoot(folders: Record<string, string[]>, transcripts: string[]) {
  const base = mkdtempSync(join(tmpdir(), "corpus-alignable-"));
  tempDirs.push(base);
  const root = {
    name: "private",
    corporaDir: join(base, "audiobooks"),
    transcriptionsDir: join(base, "transcriptions"),
  };
  mkdirSync(root.transcriptionsDir);
  for (const [folder, names] of Object.entries(folders)) {
    mkdirSync(join(root.corporaDir, folder), { recursive: true });
    for (const name of names) {
      writeFileSync(join(root.corporaDir, folder, name), "");
    }
  }
  for (const name of transcripts) {
    writeFileSync(join(root.transcriptionsDir, `${name}.vtt`), "WEBVTT");
  }
  return root;
}

describe("alignableBooks", () => {
  test("takes the books that have both a transcript and an EPUB, with their files", () => {
    const root = makeRoot(
      {
        Both: ["Both.m4b", "Other.epub", "cover.jpg"],
        "No Transcript": ["No Transcript.m4b", "A.epub", "cover.jpg"],
        "No Ebook": ["No Ebook.m4b", "cover.jpg"],
        "No Cover": ["No Cover.m4b", "No Cover.epub"],
      },
      ["Both", "No Ebook", "No Cover", "No Audiobook"],
    );
    expect(alignableBooks(root, scanRoot(root))).toEqual({
      books: [
        {
          id: makeBookId("Both"),
          base: "Both",
          vttPath: join(root.transcriptionsDir, "Both.vtt"),
          epubPath: join(root.corporaDir, "Both", "Other.epub"),
        },
      ],
      // Books left out on purpose are not a problem of the scan.
      unreadableFolders: 0,
    });
  });

  test("tells how many folders the scan couldn't read", () => {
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
      const { books, unreadableFolders } = alignableBooks(root, scanRoot(root));
      expect(books.map((book) => book.base)).toEqual(["Open"]);
      expect(unreadableFolders).toBe(1);
    } finally {
      chmodSync(closed, 0o755);
    }
  });
});
