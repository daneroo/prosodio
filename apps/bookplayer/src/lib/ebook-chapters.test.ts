import { describe, expect, test } from "bun:test";

import {
  candidatesFor,
  chapterOnScreen,
  ebookChapterId,
  ebookChapters,
  isExternalTarget,
  planTargetRepair,
  repairTargets,
  shapeToc,
  stepChapter,
} from "#/lib/ebook-chapters";
import type {
  BookPaths,
  CandidateName,
  ChapterOnScreen,
  ChapterStep,
  FoundAnchors,
  TargetResolution,
  TocNode,
} from "#/lib/ebook-chapters";

const node = (
  label: string,
  target: string,
  children: Array<TocNode> = [],
): TocNode => ({ label, target, children });

const anchors = (entries: Record<string, Array<string>>): FoundAnchors =>
  new Map(Object.entries(entries).map(([href, ids]) => [href, new Set(ids)]));

/** Every spine file loads, holding the anchors given. */
const loaded = (
  book: BookPaths,
  entries: Record<string, Array<string>> = {},
): FoundAnchors =>
  new Map([
    ...book.spine.map((href): [string, Set<string>] => [href, new Set()]),
    ...anchors(entries),
  ]);

/** Resolve a flat TOC of one or more targets against one book; every spine
 * file loads unless `found` says which do. */
function resolve(
  book: BookPaths,
  targets: Array<string>,
  found: FoundAnchors = loaded(book),
  allowed?: Array<CandidateName>,
): Array<TargetResolution> {
  const { entries } = shapeToc(targets.map((t, i) => node(`c${i}`, t)));
  return repairTargets(planTargetRepair(entries, book), found, allowed);
}

const resolved = (
  candidate: CandidateName,
  spineHref: string,
  anchor: string | null = null,
): TargetResolution => ({ kind: "resolved", candidate, spineHref, anchor });

describe("target repair: each candidate wins or falls through", () => {
  test("toc-relative: a TOC in a subfolder links relative to itself", () => {
    const book = {
      tocPath: "text/nav.xhtml",
      spine: ["text/cover.xhtml", "text/part1.xhtml"],
    };
    expect(resolve(book, ["part1.xhtml"])).toEqual([
      resolved("toc-relative", "text/part1.xhtml"),
    ]);
  });

  test("toc-relative falls through to the next candidate", () => {
    const book = { tocPath: "nav/toc.ncx", spine: ["ch1.xhtml"] };
    expect(resolve(book, ["ch1.xhtml"])).toEqual([
      resolved("path-end", "ch1.xhtml"),
    ]);
  });

  test("toc-relative wins where epub.js's reading leads elsewhere", () => {
    const book = {
      tocPath: "text/nav.xhtml",
      spine: ["ch1.xhtml", "text/ch1.xhtml"],
    };
    expect(resolve(book, ["ch1.xhtml"])).toEqual([
      resolved("toc-relative", "text/ch1.xhtml"),
    ]);
  });

  test("path-end: the target carries a folder the spine does not", () => {
    // A nav above the package folder writes `OEBPS/…`; the spine is
    // package-relative.
    const book = {
      tocPath: "../nav.xhtml",
      spine: ["cover.xhtml", "chap-1.html"],
    };
    expect(resolve(book, ["OEBPS/chap-1.html"])).toEqual([
      resolved("path-end", "chap-1.html"),
    ]);
  });

  test("path-end: the spine carries a folder the target does not", () => {
    const book = { tocPath: "toc.ncx", spine: ["Text/ch1.xhtml"] };
    expect(
      resolve(book, ["ch1.xhtml#a"], loaded(book, { "Text/ch1.xhtml": ["a"] })),
    ).toEqual([resolved("path-end", "Text/ch1.xhtml", "a")]);
  });

  test("path-end matches whole components only", () => {
    const book = { tocPath: "toc.ncx", spine: ["Text/xch1.xhtml"] };
    expect(resolve(book, ["ch1.xhtml"])).toEqual([{ kind: "broken" }]);
  });

  test("other-extension: .html and .xhtml swap, keeping the anchor", () => {
    const book = { tocPath: "toc.ncx", spine: ["Text/ch1.xhtml", "ch2.html"] };
    const found = loaded(book, { "Text/ch1.xhtml": ["s1"] });
    expect(resolve(book, ["ch1.html#s1", "Text/ch2.xhtml"], found)).toEqual([
      resolved("other-extension", "Text/ch1.xhtml", "s1"),
      resolved("other-extension", "ch2.html"),
    ]);
  });

  test("a missing anchor falls through to the next candidate", () => {
    // toc-relative and path-end both land on text/ch1.xhtml, which lacks
    // the anchor; the other extension's file has it.
    const book = {
      tocPath: "text/nav.xhtml",
      spine: ["text/ch1.xhtml", "old/ch1.html"],
    };
    const found = anchors({ "text/ch1.xhtml": [], "old/ch1.html": ["h"] });
    expect(resolve(book, ["ch1.xhtml#h"], found)).toEqual([
      resolved("other-extension", "old/ch1.html", "h"),
    ]);
  });

  test("a missing anchor in every candidate is broken, not the file start", () => {
    const book = { tocPath: "toc.ncx", spine: ["ch1.xhtml"] };
    expect(resolve(book, ["ch1.xhtml#gone"])).toEqual([{ kind: "broken" }]);
  });

  test("a file start whose file does not load is broken", () => {
    // The spine names ch2.xhtml, but the archive has no such member.
    const book = { tocPath: "toc.ncx", spine: ["ch1.xhtml", "ch2.xhtml"] };
    const found = anchors({ "ch1.xhtml": [] });
    expect(resolve(book, ["ch1.xhtml", "ch2.xhtml"], found)).toEqual([
      resolved("toc-relative", "ch1.xhtml"),
      { kind: "broken" },
    ]);
  });

  test("none wins: broken", () => {
    const book = { tocPath: "toc.ncx", spine: ["ch1.xhtml"] };
    expect(resolve(book, ["missing.xhtml"])).toEqual([{ kind: "broken" }]);
  });

  test("a removed candidate no longer rescues", () => {
    const book = { tocPath: "toc.ncx", spine: ["Text/ch1.xhtml"] };
    expect(
      resolve(book, ["ch1.xhtml"], loaded(book), [
        "toc-relative",
        "other-extension",
      ]),
    ).toEqual([{ kind: "broken" }]);
  });
});

describe("target repair: target forms", () => {
  test("fragment-only targets point into the TOC file itself", () => {
    const book = { tocPath: "text/toc.xhtml", spine: ["text/toc.xhtml"] };
    const found = anchors({ "text/toc.xhtml": ["part2"] });
    expect(resolve(book, ["#part2"], found)).toEqual([
      resolved("toc-relative", "text/toc.xhtml", "part2"),
    ]);
    const [, pathEnd, otherExtension] = candidatesFor("#part2", book);
    expect(pathEnd?.path).toBeNull();
    expect(otherExtension?.path).toBeNull();
  });

  test("percent-encoded paths and anchors are decoded on both sides", () => {
    const book = {
      tocPath: "toc.ncx",
      spine: ["Text/Chapter%201.xhtml", "Text/Chapter 2.xhtml"],
    };
    const found = loaded(book, { "Text/Chapter%201.xhtml": ["a b"] });
    expect(
      resolve(
        book,
        ["Text/Chapter 1.xhtml#a%20b", "Text/Chapter%202.xhtml"],
        found,
      ),
    ).toEqual([
      resolved("toc-relative", "Text/Chapter%201.xhtml", "a b"),
      resolved("toc-relative", "Text/Chapter 2.xhtml"),
    ]);
  });

  test("./ and ../ segments resolve against the TOC folder", () => {
    const book = { tocPath: "nav/toc.xhtml", spine: ["text/ch1.xhtml"] };
    expect(resolve(book, ["../text/./ch1.xhtml"])).toEqual([
      resolved("toc-relative", "text/ch1.xhtml"),
    ]);
  });
});

describe("target repair: ambiguous matches are rejected", () => {
  test("a non-unique path-end match", () => {
    const book = { tocPath: "toc.ncx", spine: ["a/ch1.xhtml", "b/ch1.xhtml"] };
    expect(resolve(book, ["ch1.xhtml"])).toEqual([{ kind: "broken" }]);
    expect(candidatesFor("ch1.xhtml", book)[1]).toMatchObject({
      name: "path-end",
      spineHref: null,
      matches: 2,
    });
  });

  test("a non-unique extension match", () => {
    const book = { tocPath: "toc.ncx", spine: ["a/ch1.xhtml", "b/ch1.xhtml"] };
    expect(resolve(book, ["ch1.html"])).toEqual([{ kind: "broken" }]);
    expect(candidatesFor("ch1.html", book)[2]).toMatchObject({
      name: "other-extension",
      spineHref: null,
      matches: 2,
    });
  });
});

describe("shaping the TOC", () => {
  const book = {
    tocPath: "toc.ncx",
    spine: ["part1.xhtml", "ch1.xhtml", "ch2.xhtml"],
  };

  test("an empty parent goes to its first navigable descendant", () => {
    const { entries } = shapeToc([
      node("Part One", "", [
        node("Broken", "missing.xhtml"),
        node("Chapter 1", "ch1.xhtml"),
      ]),
      node("Chapter 2", "ch2.xhtml"),
    ]);
    expect(entries.map((e) => [e.label, e.depth, e.end])).toEqual([
      ["Part One", 0, 3],
      ["Broken", 1, 2],
      ["Chapter 1", 1, 3],
      ["Chapter 2", 0, 4],
    ]);
    const resolutions = repairTargets(
      planTargetRepair(entries, book),
      loaded(book),
    );
    expect(resolutions[0]).toEqual({
      kind: "descendant",
      entry: 2,
      spineHref: "ch1.xhtml",
      anchor: null,
    });
  });

  test("an empty parent with nothing navigable below it is broken", () => {
    const { entries } = shapeToc([
      node("Part One", "", [node("Broken", "missing.xhtml")]),
      node("Chapter 2", "ch2.xhtml"),
    ]);
    const resolutions = repairTargets(
      planTargetRepair(entries, book),
      loaded(book),
    );
    expect(resolutions[0]).toEqual({ kind: "broken" });
  });

  test("a mail or web address hidden in a percent-encoded path is external", () => {
    expect(isExternalTarget("text/mailto%3aname%40example.com")).toBe(true);
    expect(isExternalTarget("Text/https%3A//example.com/")).toBe(true);
    expect(isExternalTarget("Text/mailbox.xhtml#mailto")).toBe(false);
    const shaped = shapeToc([
      node("name@example.com", "text/mailto%3aname%40example.com"),
      node("Chapter 1", "ch1.xhtml"),
    ]);
    expect(shaped.externals).toBe(1);
    expect(shaped.entries.map((e) => e.label)).toEqual(["Chapter 1"]);
  });

  test("external targets are dropped; their nested entries stay", () => {
    const shaped = shapeToc([
      node("Publisher", "https://example.com/", [
        node("Chapter 1", "ch1.xhtml"),
      ]),
      node("Mail", "mailto:a@example.com"),
      node("Chapter 2", "ch2.xhtml"),
    ]);
    expect(shaped.externals).toBe(2);
    expect(shaped.entries.map((e) => [e.label, e.depth])).toEqual([
      ["Chapter 1", 0],
      ["Chapter 2", 0],
    ]);
  });
});

describe("anchor checks", () => {
  test("grouped by file, only for candidates that land in the spine", () => {
    const book = {
      tocPath: "text/nav.xhtml",
      spine: ["text/ch1.xhtml", "text/ch2.xhtml"],
    };
    const { entries } = shapeToc([
      node("a", "ch1.xhtml#a"),
      node("b", "ch1.xhtml#b"),
      node("c", "missing.xhtml#c"),
      node("d", "ch2.xhtml"),
    ]);
    const plan = planTargetRepair(entries, book);
    expect([...plan.anchorChecks]).toEqual([
      ["text/ch1.xhtml", new Set(["a", "b"])],
      ["text/ch2.xhtml", new Set()],
    ]);
  });
});

describe("ebook chapters", () => {
  test("TOC preorder with depth; broken where nothing resolves", () => {
    const book = { tocPath: "toc.ncx", spine: ["ch1.xhtml", "ch2.xhtml"] };
    const { entries } = shapeToc([
      node("Part One", "", [
        node("Chapter 1", "ch1.xhtml"),
        node("Missing", "gone.xhtml"),
      ]),
      node("Publisher", "https://example.com/"),
      node("Chapter 2", "ch2.xhtml#nowhere"),
    ]);
    const chapters = ebookChapters(
      entries,
      repairTargets(planTargetRepair(entries, book), loaded(book)),
    );
    expect(chapters.map((c) => [c.label, c.depth, c.broken])).toEqual([
      ["Part One", 0, false],
      ["Chapter 1", 1, false],
      ["Missing", 1, true],
      ["Chapter 2", 0, true],
    ]);
    expect(new Set(chapters.map((c) => c.id)).size).toBe(chapters.length);
  });
});

describe("chapter on screen", () => {
  // Positions are plain numbers here, in reading order.
  const compare = (a: number, b: number) => a - b;
  const page = (start: number, end: number) => ({ start, end });
  const onScreen = (
    chapters: Array<[depth: number, start: number | null]>,
    displayed: { start: number; end: number } | null,
  ) =>
    chapterOnScreen(
      chapters.map(([depth]) => ({ depth })),
      chapters.map(([, start]) => start),
      displayed,
      compare,
    );
  const chapter = (index: number): ChapterOnScreen => ({
    kind: "chapter",
    id: ebookChapterId(index),
  });

  test("a chapter starting mid-page is on screen", () => {
    const toc: Array<[number, number]> = [
      [0, 0],
      [0, 15],
      [0, 30],
    ];
    expect(onScreen(toc, page(10, 20))).toEqual(chapter(1));
    expect(onScreen(toc, page(20, 29))).toEqual(chapter(1));
    expect(onScreen(toc, page(20, 30))).toEqual(chapter(2));
  });

  test("ties go to the greatest depth, then to TOC order", () => {
    expect(
      onScreen(
        [
          [0, 5],
          [1, 5],
          [2, 5],
          [1, 5],
        ],
        page(0, 10),
      ),
    ).toEqual(chapter(2));
    expect(
      onScreen(
        [
          [1, 5],
          [1, 5],
        ],
        page(0, 10),
      ),
    ).toEqual(chapter(0));
  });

  test("reading order wins over TOC order", () => {
    const toc: Array<[number, number]> = [
      [0, 30],
      [0, 10],
    ];
    expect(onScreen(toc, page(15, 20))).toEqual(chapter(1));
    expect(onScreen(toc, page(35, 40))).toEqual(chapter(0));
  });

  test("the placeholder before the first resolved target", () => {
    expect(
      onScreen(
        [
          [0, null],
          [0, 10],
        ],
        page(0, 5),
      ),
    ).toEqual({ kind: "placeholder" });
    expect(onScreen([], page(0, 5))).toEqual({ kind: "placeholder" });
  });

  test("broken chapters are never on screen", () => {
    expect(
      onScreen(
        [
          [0, 0],
          [1, null],
        ],
        page(5, 10),
      ),
    ).toEqual(chapter(0));
  });

  test("an unknown page says nothing", () => {
    expect(onScreen([[0, 0]], null)).toEqual({ kind: "unknown-page" });
  });
});

describe("chapter step", () => {
  // Positions are plain numbers in reading order. A page shows what lies
  // between its mapped bounds, plus whatever `shown` holds: targets the page
  // displays outside them (the adapter measures where they render).
  const compare = (a: number, b: number) => a - b;
  const page = (start: number, end: number) => ({ start, end });
  const step = (
    direction: -1 | 1,
    chapters: Array<[depth: number, start: number | null]>,
    displayed: { start: number; end: number } | null,
    shown: Array<number> = [],
  ) =>
    stepChapter(
      direction,
      chapters.map(([depth]) => ({ depth })),
      chapters.map(([, start]) => start),
      displayed,
      compare,
      (p) =>
        displayed !== null &&
        ((p >= displayed.start && p <= displayed.end) || shown.includes(p)),
    );
  const chapter = (index: number): ChapterStep => ({
    kind: "chapter",
    id: ebookChapterId(index),
  });
  const NONE: ChapterStep = { kind: "none" };
  const book: Array<[number, number]> = [
    [0, 0],
    [0, 100],
    [0, 200],
  ];

  test("« at mid-chapter restarts it; again steps back", () => {
    expect(step(-1, book, page(150, 160))).toEqual(chapter(1));
    expect(step(-1, book, page(100, 110))).toEqual(chapter(0));
  });

  test("» goes to the nearest chapter beyond the page", () => {
    expect(step(1, book, page(0, 10))).toEqual(chapter(1));
    expect(step(1, book, page(150, 160))).toEqual(chapter(2));
  });

  test("a chapter start at the leading edge is on the page", () => {
    // The page's mapped start (105) is the first word after the heading.
    expect(step(-1, book, page(105, 120), [100])).toEqual(chapter(0));
  });

  test("an opener image on the page before the text: « restarts there", () => {
    // Chapter 1 opens with an image page; this page's text (105) follows
    // it, so the start renders on the previous page.
    expect(step(-1, book, page(105, 120))).toEqual(chapter(1));
  });

  test("an empty anchor after the page's last text is on the page", () => {
    // Chapter 1's anchor (100) renders below the last text (95), mapped as
    // the page's end: » passes over it.
    expect(step(1, book, page(50, 95), [100])).toEqual(chapter(2));
    expect(step(1, book, page(50, 95))).toEqual(chapter(1));
  });

  test("entries sharing a page are skipped", () => {
    const shared: Array<[number, number]> = [
      [0, 0],
      [0, 100],
      [1, 105],
      [0, 200],
    ];
    // From beyond: « lands on the later of the two, which shows both.
    expect(step(-1, shared, page(150, 160))).toEqual(chapter(2));
    // Then « passes over both, » passes over the second.
    expect(step(-1, shared, page(100, 120))).toEqual(chapter(0));
    expect(step(1, shared, page(100, 120))).toEqual(chapter(3));
    // From before: » lands on the first; again it passes over both.
    expect(step(1, shared, page(0, 10))).toEqual(chapter(1));
  });

  test("broken chapters are skipped", () => {
    const broken: Array<[number, number | null]> = [
      [0, 0],
      [0, null],
      [0, 200],
    ];
    expect(step(1, broken, page(0, 10))).toEqual(chapter(2));
    expect(step(-1, broken, page(200, 210))).toEqual(chapter(0));
  });

  test("ties go to the greatest depth, then to TOC order", () => {
    const tied: Array<[number, number]> = [
      [0, 100],
      [1, 100],
      [1, 100],
    ];
    expect(step(1, tied, page(0, 10))).toEqual(chapter(1));
    expect(step(-1, tied, page(150, 160))).toEqual(chapter(1));
  });

  test("each direction is disabled only without a destination", () => {
    expect(step(-1, book, page(0, 10))).toEqual(NONE);
    expect(step(1, book, page(0, 10))).not.toEqual(NONE);
    expect(step(1, book, page(200, 210))).toEqual(NONE);
    expect(step(-1, book, page(200, 210))).not.toEqual(NONE);
    // Before the first chapter (front matter): « has nowhere to go.
    expect(step(-1, [[0, 100]], page(0, 10))).toEqual(NONE);
    expect(step(1, [], page(0, 10))).toEqual(NONE);
  });

  test("« works at the first chapter when its start is off screen", () => {
    expect(step(-1, book, page(50, 60))).toEqual(chapter(0));
  });

  test("an unknown page takes no step", () => {
    expect(step(-1, book, null)).toEqual({ kind: "unknown-page" });
    expect(step(1, book, null)).toEqual({ kind: "unknown-page" });
  });
});
