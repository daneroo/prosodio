import { describe, expect, test } from "bun:test";

import { EpubCFI } from "epubjs";
import { JSDOM } from "jsdom";

import {
  comparePositions,
  pointOnPage,
  stepsMixed,
} from "#/lib/ebook-chapter-adapter";
import type {
  ChapterPosition,
  EpubSpineIndex,
} from "#/lib/ebook-chapter-adapter";

const BASE = "/6/4[ch1]";

type Point = Extract<ChapterPosition, { kind: "point" }>;

/** One section document, and point positions in it. */
function section(body: string) {
  const { window } = new JSDOM(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${body}</body></html>`,
    { contentType: "application/xhtml+xml" },
  );
  // epub.js finds CFI nodes by XPath and reads the browser's global
  // XPathResult, which a test runtime lacks.
  (globalThis as { XPathResult?: unknown }).XPathResult ??= window.XPathResult;
  const { document } = window;
  const element = (id: string): Point => {
    const found = document.getElementById(id);
    if (!found) throw new Error(`no #${id}`);
    return { kind: "point", cfi: new EpubCFI(found, BASE).toString() };
  };
  /** A point `offset` characters into the text node `node` of `parentId`. */
  const text = (parentId: string, node: number, offset: number): Point => {
    const parent = document.getElementById(parentId);
    const target = parent?.childNodes[node];
    if (!target) throw new Error(`no text ${node} in #${parentId}`);
    const range = document.createRange();
    range.setStart(target, offset);
    range.collapse(true);
    return { kind: "point", cfi: new EpubCFI(range, BASE).toString() };
  };
  return { document, element, text };
}

describe("ordering positions", () => {
  // <p>aaa<a id="c"/>bbb</p>: epub.js numbers the anchor as the paragraph's
  // first element and "aaa" as its first text node, then compares the two
  // numbers, so the anchor sorts before the text that precedes it.
  const { document, element, text } = section(
    `<p id="p">aaa<a id="c"></a>bbb</p>`,
  );
  const anchor = element("c");
  const before = text("p", 0, 2);
  const after = text("p", 2, 1);

  test("epub.js alone sorts an inline anchor before its preceding text", () => {
    expect(new EpubCFI().compare(anchor.cfi, before.cfi)).toBeLessThan(0);
  });

  test("with the document at hand, the anchor follows its preceding text", () => {
    const compare = comparePositions(EpubCFI, () => document);
    expect(compare(anchor, before)).toBeGreaterThan(0);
    expect(compare(before, anchor)).toBeLessThan(0);
    expect(compare(anchor, after)).toBeLessThan(0);
  });

  test("positions of one kind keep epub.js's order", () => {
    const compare = comparePositions(EpubCFI, () => null);
    expect(compare(before, after)).toBeLessThan(0);
    const fileStart: ChapterPosition = {
      kind: "file-start",
      spine: 1 as EpubSpineIndex,
    };
    expect(compare(fileStart, before)).toBeLessThan(0);
  });
});

describe("stepsMixed", () => {
  const el = (index: number) => ({ type: "element" as const, index });
  const tx = (index: number) => ({ type: "text" as const, index });
  test("parting on an element and a text node is mixed", () => {
    expect(stepsMixed([el(1), el(0)], [el(1), tx(0)])).toBe(true);
    expect(stepsMixed([el(1), el(2)], [el(1), tx(0)])).toBe(true);
  });
  test("parting on two elements or two texts is not", () => {
    expect(stepsMixed([el(1), el(0)], [el(1), el(2)])).toBe(false);
    expect(stepsMixed([el(1), tx(0)], [el(1), tx(1)])).toBe(false);
    expect(stepsMixed([el(1)], [el(1), tx(0)])).toBe(false);
  });
});

describe("pointOnPage", () => {
  // A two-page spread 1000 px wide; the frame holds every column and is
  // scrolled 2000 px left, so its third and fourth columns show.
  const viewport = { left: 0, top: 50, right: 1000, bottom: 850 };
  const frame = { left: -2000, top: 50 };
  test("both pages of a spread show", () => {
    expect(pointOnPage({ left: 2010, top: 20 }, frame, viewport)).toBe(true);
    expect(pointOnPage({ left: 2990, top: 700 }, frame, viewport)).toBe(true);
  });
  test("the columns before and after do not", () => {
    expect(pointOnPage({ left: 1990, top: 20 }, frame, viewport)).toBe(false);
    expect(pointOnPage({ left: 3000, top: 20 }, frame, viewport)).toBe(false);
  });
  test("a file's start shows only on its first page", () => {
    expect(pointOnPage({ left: 0, top: 0 }, frame, viewport)).toBe(false);
    expect(
      pointOnPage({ left: 0, top: 0 }, { left: 0, top: 50 }, viewport),
    ).toBe(true);
  });
});
