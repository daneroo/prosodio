import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  chooseEpub,
  classifyMatch,
  makeBookId,
  normalizeBasename,
  parseBasename,
  scanRoot,
} from "./scan.ts";
import type { CorpusRoot, ScanFindingCode } from "./types.ts";

const tempDirs: Array<string> = [];

// Concrete (non-optional transcriptionsDir) so callers below can join() into
// it directly; still structurally a CorpusRoot when passed to scanRoot.
function makeRoot(): {
  name: string;
  corporaDir: string;
  transcriptionsDir: string;
} {
  const base = mkdtempSync(join(tmpdir(), "bookplayer-scan-"));
  tempDirs.push(base);
  const corporaDir = join(base, "audiobooks");
  const transcriptionsDir = join(base, "transcriptions");
  mkdirSync(corporaDir, { recursive: true });
  mkdirSync(transcriptionsDir, { recursive: true });
  return { name: "fixtures", corporaDir, transcriptionsDir };
}

function addBook(root: CorpusRoot, relDir: string, files: Array<string>): void {
  const dir = join(root.corporaDir, relDir);
  mkdirSync(dir, { recursive: true });
  for (const file of files) writeFileSync(join(dir, file), "");
}

function codesOf(findings: Array<{ code: ScanFindingCode }>): Array<string> {
  return findings.map((f) => f.code);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("scanRoot grouping", () => {
  test("canonical book with cover.jpg, epub and vtt capabilities", () => {
    const root = makeRoot();
    addBook(root, "Author - Book One", [
      "Author - Book One.m4b",
      "Author - Book One.epub",
      "cover.jpg",
    ]);
    writeFileSync(
      join(root.transcriptionsDir, "Author - Book One.vtt"),
      "WEBVTT",
    );

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(1);
    const book = books[0];
    if (!book) throw new Error("expected one book");
    expect(book.id).toMatch(/^[a-f0-9]{12}$/);
    expect(book.basename).toBe("Author - Book One");
    expect(book.coverRelPath).toBe(join("Author - Book One", "cover.jpg"));
    expect(book.epubRelPath).toBe(
      join("Author - Book One", "Author - Book One.epub"),
    );
    expect(book.epubMatch).toBe("exact");
    expect(book.hasVtt).toBe(true);
    expect(book.vttMatch).toBe("exact");
    expect(book.metadata.author).toBe("Author");
    expect(book.metadata.title).toBe("Book One");
    expect(findings).toHaveLength(0);
  });

  test("cover.png fallback and jpg preference", () => {
    const root = makeRoot();
    addBook(root, "png-only", ["A.m4b", "cover.png"]);
    addBook(root, "both-covers", ["B.m4b", "cover.jpg", "cover.png"]);

    const { books } = scanRoot(root);
    const pngBook = books.find((b) => b.basename === "A");
    const bothBook = books.find((b) => b.basename === "B");
    expect(pngBook?.coverRelPath).toBe(join("png-only", "cover.png"));
    expect(bothBook?.coverRelPath).toBe(join("both-covers", "cover.jpg"));
  });

  test("epub and vtt are optional capabilities, not requirements", () => {
    const root = makeRoot();
    addBook(root, "audio-only", ["Solo.m4b", "cover.jpg"]);

    const { books } = scanRoot(root);
    expect(books).toHaveLength(1);
    expect(books[0]?.epubRelPath).toBeNull();
    expect(books[0]?.epubMatch).toBe("absent");
    expect(books[0]?.hasVtt).toBe(false);
    expect(books[0]?.vttMatch).toBe("absent");
  });

  test("orphan assets never become books", () => {
    const root = makeRoot();
    addBook(root, "orphan-epub", ["Lonely.epub", "cover.jpg"]);
    addBook(root, "no-cover", ["Bare.m4b"]);
    writeFileSync(join(root.transcriptionsDir, "Ghost.vtt"), "WEBVTT");

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(0);
    const finding = findings.find((f) => f.relDir === "no-cover");
    expect(finding?.code).toBe("no-cover");
    expect(finding?.detail).toContain("no cover");
    expect(finding?.severity).toBe("failure");
  });

  test("multiple m4b files exclude the directory with a finding", () => {
    const root = makeRoot();
    addBook(root, "double", ["One.m4b", "Two.m4b", "cover.jpg"]);

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(0);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe("multi-m4b");
    expect(findings[0]?.relDir).toBe("double");
    expect(findings[0]?.detail).toContain("single-m4b invariant");
    expect(findings[0]?.severity).toBe("failure");
  });

  // Skipped when running as root (e.g. some container CI images): root
  // bypasses the permission bits this test relies on to force readdirSync
  // to fail.
  const runningAsRoot =
    typeof process.getuid === "function" && process.getuid() === 0;
  test.skipIf(runningAsRoot)(
    "unreadable directory records a finding and the walk continues",
    () => {
      const root = makeRoot();
      addBook(root, "sibling", ["Sibling.m4b", "cover.jpg"]);
      const blockedDir = join(root.corporaDir, "blocked");
      mkdirSync(blockedDir);
      chmodSync(blockedDir, 0o000);
      try {
        const { books, findings } = scanRoot(root);
        expect(books.map((b) => b.basename)).toEqual(["Sibling"]);
        const finding = findings.find((f) => f.relDir === "blocked");
        expect(finding?.code).toBe("unreadable-dir");
        expect(finding?.detail).toContain("unreadable directory");
        expect(finding?.severity).toBe("failure");
      } finally {
        chmodSync(blockedDir, 0o755);
      }
    },
  );

  test("epub basename mismatch classifies as mismatch, not a finding", () => {
    const root = makeRoot();
    addBook(root, "mismatch", [
      "Audio Name.m4b",
      "Text Name.epub",
      "cover.jpg",
    ]);

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(1);
    expect(books[0]?.epubRelPath).toBe(join("mismatch", "Text Name.epub"));
    expect(books[0]?.epubMatch).toBe("mismatch");
    // The old prose "basename mismatch" warning is gone entirely — match
    // quality replaces it, not a finding code.
    expect(codesOf(findings)).not.toContain("basename-mismatch");
    expect(findings).toHaveLength(0);
  });

  test("epub basename differing only by case/punctuation classifies as near", () => {
    const root = makeRoot();
    addBook(root, "near-epub", [
      "Author - Book One.m4b",
      "author - book one!.epub",
      "cover.jpg",
    ]);

    const { books } = scanRoot(root);
    expect(books[0]?.epubMatch).toBe("near");
  });

  describe("a folder with several epubs", () => {
    test("the one named like the audiobook wins over an earlier name", () => {
      const root = makeRoot();
      addBook(root, "omnibus", [
        "Author - Series 1 - Book One.m4b",
        "Author - Series - Omnibus.epub",
        "Author - Series 1 - Book One.epub",
        "cover.jpg",
      ]);

      const { books } = scanRoot(root);
      expect(books[0]?.epubRelPath).toBe(
        join("omnibus", "Author - Series 1 - Book One.epub"),
      );
      expect(books[0]?.epubMatch).toBe("exact");
    });

    test("without one named like the audiobook, the first by name wins", () => {
      const root = makeRoot();
      addBook(root, "others", [
        "Book One.m4b",
        "Second Edition.epub",
        "First Edition.epub",
        "cover.jpg",
      ]);

      const { books } = scanRoot(root);
      expect(books[0]?.epubRelPath).toBe(join("others", "First Edition.epub"));
      expect(books[0]?.epubMatch).toBe("mismatch");
    });

    test("a name differing only in case is still named like the audiobook", () => {
      const root = makeRoot();
      addBook(root, "case", [
        "Book One.m4b",
        "A Collection.epub",
        "book one.epub",
        "cover.jpg",
      ]);

      const { books } = scanRoot(root);
      expect(books[0]?.epubRelPath).toBe(join("case", "book one.epub"));
      expect(books[0]?.epubMatch).toBe("near");
    });

    // Not on disk: a case-insensitive volume can't hold both names.
    test("the exact name wins over one differing in case", () => {
      expect(chooseEpub("Book One", ["BOOK ONE.epub", "Book One.epub"])).toBe(
        "Book One.epub",
      );
    });

    test("a name differing in punctuation is not", () => {
      const root = makeRoot();
      addBook(root, "punctuation", [
        "The Book's Name.m4b",
        "A Collection.epub",
        "The Books Name.epub",
        "cover.jpg",
      ]);

      const { books } = scanRoot(root);
      expect(books[0]?.epubRelPath).toBe(
        join("punctuation", "A Collection.epub"),
      );
    });
  });

  test("vtt exact name is present and hasVtt true", () => {
    const root = makeRoot();
    addBook(root, "vtt-exact", ["Vtt Exact.m4b", "cover.jpg"]);
    writeFileSync(join(root.transcriptionsDir, "Vtt Exact.vtt"), "WEBVTT");

    const { books } = scanRoot(root);
    expect(books[0]?.vttMatch).toBe("exact");
    expect(books[0]?.hasVtt).toBe(true);
  });

  test("vtt case-variant name in the transcriptions dir classifies as near but hasVtt stays false", () => {
    const root = makeRoot();
    addBook(root, "vtt-near", ["Vtt Near.m4b", "cover.jpg"]);
    // Case-only difference from the m4b basename.
    writeFileSync(join(root.transcriptionsDir, "VTT NEAR.vtt"), "WEBVTT");

    const { books } = scanRoot(root);
    expect(books[0]?.vttMatch).toBe("near");
    // hasVtt (playback contract) is unaffected by grading — near is
    // evidence for the align-soft-basename-match backlog item only.
    expect(books[0]?.hasVtt).toBe(false);
  });

  test("no vtt candidate at all classifies as absent", () => {
    const root = makeRoot();
    addBook(root, "vtt-absent", ["Vtt Absent.m4b", "cover.jpg"]);

    const { books } = scanRoot(root);
    expect(books[0]?.vttMatch).toBe("absent");
    expect(books[0]?.hasVtt).toBe(false);
  });

  test("transcripts no audiobook is named like are listed by name", () => {
    const root = makeRoot();
    addBook(root, "kept", ["Kept.m4b", "cover.jpg"]);
    addBook(root, "no-cover", ["Bare.m4b"]);
    addBook(root, "near", ["Nearly Right.m4b", "cover.jpg"]);
    for (const name of ["Kept", "Orphan", "Bare", "nearly right"]) {
      writeFileSync(join(root.transcriptionsDir, `${name}.vtt`), "WEBVTT");
    }

    expect(scanRoot(root).transcriptsWithoutAudiobook).toEqual([
      "nearly right",
      "Orphan",
    ]);
  });

  test("CorpusRoot with no transcriptionsDir: every book reads vttMatch absent (bare-path staging)", () => {
    const { name, corporaDir } = makeRoot();
    const root: CorpusRoot = { name, corporaDir };
    addBook(root, "no-vtt-dir", ["No Vtt Dir.m4b", "cover.jpg"]);

    const { books } = scanRoot(root);
    expect(books[0]?.vttMatch).toBe("absent");
    expect(books[0]?.hasVtt).toBe(false);
  });

  test("hidden files and directories are skipped", () => {
    const root = makeRoot();
    addBook(root, ".hidden-dir", ["Ghost.m4b", "cover.jpg"]);
    addBook(root, "visible", ["Real.m4b", "cover.jpg", ".DS_Store"]);

    const { books } = scanRoot(root);
    expect(books.map((b) => b.basename)).toEqual(["Real"]);
  });

  test("books nest at any depth", () => {
    const root = makeRoot();
    addBook(root, join("series", "part one", "deep"), [
      "Deep.m4b",
      "cover.jpg",
    ]);

    const { books } = scanRoot(root);
    expect(books).toHaveLength(1);
    expect(books[0]?.relDir).toBe(join("series", "part one", "deep"));
  });

  test("duplicate basenames: first sorted relDir wins, rest carry a finding", () => {
    const root = makeRoot();
    addBook(root, join("a", "dup"), ["Same Book.m4b", "cover.jpg"]);
    addBook(root, join("b", "dup"), ["Same Book.m4b", "cover.jpg"]);

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(1);
    expect(books[0]?.relDir).toBe(join("a", "dup"));
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe("duplicate-basename");
    expect(findings[0]?.detail).toContain("duplicate basename");
    expect(findings[0]?.severity).toBe("failure");
  });

  test("output is sorted by basename", () => {
    const root = makeRoot();
    addBook(root, "z", ["Zeta.m4b", "cover.jpg"]);
    addBook(root, "a", ["Alpha.m4b", "cover.jpg"]);

    const { books } = scanRoot(root);
    expect(books.map((b) => b.basename)).toEqual(["Alpha", "Zeta"]);
  });
});

describe("scanRoot stray-file findings", () => {
  test("an unrecognized file in a book dir is a stray-file warning", () => {
    const root = makeRoot();
    addBook(root, "Author - Book One", [
      "Author - Book One.m4b",
      "cover.jpg",
      "notes.txt",
    ]);

    const { books, findings } = scanRoot(root);
    expect(books).toHaveLength(1);
    const stray = findings.find((f) => f.code === "stray-file");
    expect(stray).toBeDefined();
    expect(stray?.relDir).toBe("Author - Book One");
    expect(stray?.detail).toContain("notes.txt");
    expect(stray?.severity).toBe("warning");
  });

  test("a stray at root level and one in a series-level dir both fire, per directory level", () => {
    const root = makeRoot();
    writeFileSync(join(root.corporaDir, "root-stray.txt"), "");
    addBook(root, join("Series", "Author - Book One"), [
      "Author - Book One.m4b",
      "cover.jpg",
    ]);
    writeFileSync(join(root.corporaDir, "Series", "series-stray.txt"), "");

    const { findings } = scanRoot(root);
    const strays = findings.filter((f) => f.code === "stray-file");
    expect(strays).toHaveLength(2);
    const rootStray = strays.find((f) => f.detail.includes("root-stray.txt"));
    expect(rootStray?.relDir).toBe(".");
    const seriesStray = strays.find((f) =>
      f.detail.includes("series-stray.txt"),
    );
    expect(seriesStray?.relDir).toBe("Series");
  });

  test("uppercase .M4B extension is not stray, matching the existing case-insensitive extension match used for records", () => {
    const root = makeRoot();
    addBook(root, "upper-ext", ["Upper Ext.M4B", "cover.jpg"]);

    const { books, findings } = scanRoot(root);
    expect(findings.filter((f) => f.code === "stray-file")).toHaveLength(0);
    // Documents existing behavior (unchanged by this feature): the .m4b
    // extension check that feeds record-building already lowercases before
    // comparing, so an uppercase .M4B is grouped into a book same as today.
    expect(books).toHaveLength(1);
    expect(books[0]?.basename).toBe("Upper Ext");
  });

  test('"Cover.JPG" is not stray (case-insensitive allowlist) but no-cover still fires: the record check stays exact-case', () => {
    const root = makeRoot();
    addBook(root, "wrong-case-cover", ["Wrong Case.m4b", "Cover.JPG"]);

    const { books, findings } = scanRoot(root);
    expect(findings.filter((f) => f.code === "stray-file")).toHaveLength(0);
    expect(books).toHaveLength(0);
    const noCover = findings.find((f) => f.code === "no-cover");
    expect(noCover?.relDir).toBe("wrong-case-cover");
  });

  test("MD5SUM is ignored silently: not stray", () => {
    const root = makeRoot();
    addBook(root, "with-md5", ["With Md5.m4b", "cover.jpg", "MD5SUM"]);

    const { findings } = scanRoot(root);
    expect(findings.filter((f) => f.code === "stray-file")).toHaveLength(0);
  });

  test("metadata.json is recognized, not stray", () => {
    const root = makeRoot();
    addBook(root, "with-metadata", [
      "With Metadata.m4b",
      "cover.jpg",
      "metadata.json",
    ]);

    const { findings } = scanRoot(root);
    expect(findings.filter((f) => f.code === "stray-file")).toHaveLength(0);
  });

  test('a random .jpg ("back.jpg") is stray', () => {
    const root = makeRoot();
    addBook(root, "with-back-jpg", [
      "With Back Jpg.m4b",
      "cover.jpg",
      "back.jpg",
    ]);

    const { findings } = scanRoot(root);
    const stray = findings.find((f) => f.code === "stray-file");
    expect(stray).toBeDefined();
    expect(stray?.detail).toContain("back.jpg");
  });
});

describe("makeBookId", () => {
  test("is a stable 12-hex digest of the normalized basename", () => {
    expect(makeBookId("My Book")).toBe(makeBookId("  my book ".trim()));
    expect(makeBookId("My Book")).toMatch(/^[a-f0-9]{12}$/);
    expect(makeBookId("My Book")).not.toBe(makeBookId("My Other Book"));
  });
});

describe("parseBasename", () => {
  test("author - title", () => {
    expect(parseBasename("Iain M. Banks - Use Of Weapons")).toEqual({
      author: "Iain M. Banks",
      title: "Use Of Weapons",
    });
  });

  test("author - series - title takes the last segment as title", () => {
    expect(
      parseBasename("Iain M. Banks - Culture 03 - Use Of Weapons"),
    ).toEqual({ author: "Iain M. Banks", title: "Use Of Weapons" });
  });

  test("no separator: all title", () => {
    expect(parseBasename("Standalone")).toEqual({
      author: null,
      title: "Standalone",
    });
  });
});

describe("normalizeBasename", () => {
  test("lowercases and trims", () => {
    expect(normalizeBasename("  My Book  ")).toBe("my book");
  });

  test("collapses internal whitespace runs to one space", () => {
    expect(normalizeBasename("My    Book")).toBe("my book");
  });

  test("strips punctuation but keeps letters, numbers, and spaces", () => {
    expect(normalizeBasename("Author - Book: Part 2!")).toBe(
      "author book part 2",
    );
  });

  test("applies Unicode NFKC normalization", () => {
    // "cafe" with an acute accent: precomposed (NFC, "\u00e9") vs.
    // "e" + a combining acute accent (NFD, "e\u0301").
    const precomposed = "caf\u00e9";
    const decomposed = "cafe\u0301";
    expect(precomposed).not.toBe(decomposed); // sanity: distinct code units
    expect(normalizeBasename(precomposed)).toBe(normalizeBasename(decomposed));
  });
});

describe("classifyMatch", () => {
  test("identical strings are exact", () => {
    expect(classifyMatch("Author - Book", "Author - Book")).toBe("exact");
  });

  test("case-only difference is near", () => {
    expect(classifyMatch("Author - Book", "author - book")).toBe("near");
  });

  test("punctuation-only difference is near", () => {
    expect(classifyMatch("Author - Book!", "Author Book")).toBe("near");
  });

  test("unrelated strings are a mismatch", () => {
    expect(classifyMatch("Author - Book One", "Totally Different")).toBe(
      "mismatch",
    );
  });
});
