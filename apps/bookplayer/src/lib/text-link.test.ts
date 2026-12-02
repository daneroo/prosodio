import { describe, expect, test } from "bun:test";

import { resolveTextLink } from "#/lib/text-link";
import type { SpineEntry } from "#/lib/text-link";

const ORIGIN = "http://localhost:3000";
const spine: Array<SpineEntry> = [
  { href: "Text/cover.xhtml", url: "/OEBPS/Text/cover.xhtml" },
  { href: "Text/ch 1.xhtml", url: "/OEBPS/Text/ch 1.xhtml" },
  { href: "notes.xhtml", url: "/OEBPS/notes.xhtml" },
];
const base = `${ORIGIN}/OEBPS/Text/cover.xhtml`;

describe("resolveTextLink", () => {
  test("a sibling file, with its fragment", () => {
    expect(resolveTextLink("ch%201.xhtml#p3", base, spine)).toEqual({
      kind: "in-book",
      spineHref: "Text/ch 1.xhtml",
      anchor: "p3",
    });
  });

  test("a file in a parent folder", () => {
    expect(resolveTextLink("../notes.xhtml#n1", base, spine)).toEqual({
      kind: "in-book",
      spineHref: "notes.xhtml",
      anchor: "n1",
    });
  });

  test("a fragment in the same file", () => {
    expect(resolveTextLink("#top", base, spine)).toEqual({
      kind: "in-book",
      spineHref: "Text/cover.xhtml",
      anchor: "top",
    });
  });

  test("no fragment is the start of the file; a fragment is decoded", () => {
    expect(resolveTextLink("../notes.xhtml", base, spine)).toEqual({
      kind: "in-book",
      spineHref: "notes.xhtml",
      anchor: null,
    });
    expect(resolveTextLink("#a%20b", base, spine)).toEqual({
      kind: "in-book",
      spineHref: "Text/cover.xhtml",
      anchor: "a b",
    });
  });

  test("a file not in the spine is dead", () => {
    expect(resolveTextLink("missing.xhtml", base, spine)).toEqual({
      kind: "dead",
    });
    expect(resolveTextLink("../Images/map.jpg", base, spine)).toEqual({
      kind: "dead",
    });
  });

  test("web and mail links leave the book", () => {
    expect(resolveTextLink("https://example.com/", base, spine)).toEqual({
      kind: "external",
    });
    expect(resolveTextLink("mailto:a@example.com", base, spine)).toEqual({
      kind: "external",
    });
  });

  test("a protocol-relative link leaves the book, though its path names a spine file", () => {
    // epub.js would strip the host and display OEBPS/notes.xhtml.
    expect(
      resolveTextLink("//example.com/OEBPS/notes.xhtml", base, spine),
    ).toEqual({ kind: "external" });
  });

  test("other schemes are never followed", () => {
    expect(resolveTextLink("javascript:alert(1)", base, spine)).toEqual({
      kind: "dead",
    });
  });
});
