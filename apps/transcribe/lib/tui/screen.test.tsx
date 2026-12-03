/** @jsxImportSource @opentui/react */
import { afterEach, describe, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import type { TranscribeTuiDeps } from "./deps.ts";
import type { Book, Storage } from "./library.ts";
import { Screen } from "./screen.tsx";

const GiB = 2 ** 30;
const MiB = 2 ** 20;
const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const book = (
  name: string,
  date: string,
  sizeBytes: number,
  hasEbook = true,
): Book => ({
  name,
  path: `/books/${name}/${name}.m4b`,
  mtimeMs: day(date),
  sizeBytes,
  hasEbook,
});

const BOOKS: Book[] = [
  book(
    "Alastair Reynolds - Revelation Space 01 - Revelation Space",
    "2023-11-20",
    1.9 * GiB,
  ),
  book("Iain M. Banks - Culture 08 - Matter", "2024-03-01", 1.1 * GiB),
  book("Anonymous - No Ebook Here", "2025-01-01", 300 * MiB, false),
  book("Ursula K. Le Guin - The Dispossessed", "2022-06-15", 512 * MiB),
];
const STORAGE: Storage = {
  cache: { count: 110, bytes: 67.5 * GiB },
  work: { count: 14, bytes: 12.5 * GiB },
};

function fakeDeps(books: Book[] = BOOKS): TranscribeTuiDeps {
  return {
    library: {
      load: () => ({
        books: books.map((b) => ({ ...b })),
        totals: { m4b: 1001, epub: 592, vtt: 284 },
      }),
      storage: () => STORAGE,
    },
  };
}

let current: Awaited<ReturnType<typeof testRender>> | null = null;
afterEach(async () => {
  const t = current;
  if (t && !t.renderer.isDestroyed) await act(() => t.dispose());
  current = null;
});

async function open(width = 80, height = 24, deps = fakeDeps()) {
  current = await testRender(<Screen deps={deps} />, { width, height });
  await current.renderOnce();
  return current;
}

/** The frame's rows, right-trimmed. */
const rows = (frame: string) => frame.split("\n").map((r) => r.trimEnd());
/** The views box rows that list books (they start with "│▌" or "│ "). */
const bookLines = (frame: string) =>
  rows(frame).filter((r) => /^│[▌ ] {3}\S/.test(r));

/** Press keys, then return the frame (or "" once the screen has quit). */
async function press(
  t: Awaited<ReturnType<typeof testRender>>,
  ...keys: Array<() => unknown>
) {
  for (const k of keys) {
    await act(async () => {
      await k();
    });
    if (t.renderer.isDestroyed) return "";
    await t.renderOnce();
  }
  return t.captureCharFrame();
}

const selectedLine = (frame: string) =>
  rows(frame).find((r) => r.startsWith("│▌"));

// Matches the prototype's layout A, except the idle run box line and the
// legend, which gain their text with the keys they name (#89, #90).
const FRAME_80x24 = [
  "╭─ ¶) Prosodio Transcribe ─────────────────────────────────────────────────────╮",
  "│ Books m4b 1,001  ·  epub 592  ·  vtt 284  ·  epub&!vtt 3                     │",
  "│ Clean 67.5G · 12.5G  X clean  T auto on                                      │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
  "╭─ Untranscribed (3) ─ Queue (0) ─ Failed (0) ─────────────────────────────────╮",
  "│ / search   ebook required   sort newest                                      │",
  "│▌   Iain M. Banks - Culture 08 - Matter                    ◆ 2024-03-01  1.1G │",
  "│    Alastair Reynolds - …ation Space 01 - Revelation Space ◆ 2023-11-20  1.9G │",
  "│    Ursula K. Le Guin - The Dispossessed                   ◆ 2022-06-15  512M │",
  ...Array.from(
    { length: 8 },
    () =>
      "│                                                                              │",
  ),
  "╰──────────────────────────────────────────────────────────────────────────────╯",
  " Iain M. Banks - Culture 08 - Matter",
  "╭─  ■ STOPPED  ──────────────────────────────────────────── done 0 · failed 0 ─╮",
  "│                                                                              │",
  "│                                                                              │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
  " Tab view  q quit",
  "",
];

describe("transcribe TUI screen", () => {
  test("80×24: header, rows newest first with ebook required, detail, run box, legend", async () => {
    const t = await open();
    expect(rows(t.captureCharFrame())).toEqual(FRAME_80x24);
  });

  test("header: Books totals and Clean usage, short Clean line when narrow", async () => {
    const t = await open(100, 24);
    const wide = t.captureCharFrame();
    expect(wide).toContain("╭─ ¶) Prosodio Transcribe ──");
    expect(wide).toContain(
      "│ Books m4b 1,001  ·  epub 592  ·  vtt 284  ·  epub&!vtt 3 ",
    );
    expect(wide).toContain(
      "│ Clean cache 110 files 67.5G  ·  work 14 runs 12.5G   X clean now   T auto-clean on ",
    );
    const frame = await press(t, () => t.resize(80, 24));
    expect(frame).toContain("│ Clean 67.5G · 12.5G  X clean  T auto on ");
  });

  test("the pilcrow is drawn in the logo's rust", async () => {
    const t = await open();
    const spans = t.captureSpans().lines[0]!.spans;
    const pilcrow = spans.find((sp) => sp.text.includes("¶)"))!;
    const hex = (c: number) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, "0");
    const { r, g, b } = pilcrow.fg;
    expect(`#${hex(r)}${hex(g)}${hex(b)}`).toBe("#d37c43");
  });

  test("Tab and Shift+Tab cycle the views; empty views say so", async () => {
    const t = await open();
    let frame = t.captureCharFrame();
    expect(frame).toContain("╭─ Untranscribed (3) ─ Queue (0) ─ Failed (0) ─");
    frame = await press(t, () => t.mockInput.pressTab());
    expect(frame).toContain("Queue is empty · add books from Untranscribed");
    expect(frame).not.toContain("/ search");
    frame = await press(t, () => t.mockInput.pressTab());
    expect(frame).toContain("No failures");
    frame = await press(t, () => t.mockInput.pressTab());
    expect(bookLines(frame)).toHaveLength(3);
    frame = await press(t, () => t.mockInput.pressTab({ shift: true }));
    expect(frame).toContain("No failures");
  });

  test("an empty library says no books match", async () => {
    const t = await open(80, 24, fakeDeps([]));
    expect(t.captureCharFrame()).toContain("No books match");
  });

  test("↑ ↓ move the selection and the detail line follows", async () => {
    const t = await open();
    let frame = t.captureCharFrame();
    expect(selectedLine(frame)).toContain(
      "Iain M. Banks - Culture 08 - Matter",
    );
    expect(rows(frame)).toContain(" Iain M. Banks - Culture 08 - Matter");

    frame = await press(t, () => t.mockInput.pressArrow("down"));
    expect(selectedLine(frame)).toContain("Alastair Reynolds");
    expect(rows(frame)).toContain(
      " Alastair Reynolds - Revelation Space 01 - Revelation Space",
    );

    // the selection stops at the ends
    frame = await press(
      t,
      () => t.mockInput.pressArrow("down"),
      () => t.mockInput.pressArrow("down"),
    );
    expect(selectedLine(frame)).toContain("Le Guin");
    frame = await press(t, () => t.mockInput.pressArrow("up"));
    expect(selectedLine(frame)).toContain("Alastair Reynolds");
  });

  test("PgDn and PgUp move ten rows and scroll the list", async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      book(
        `Author ${String(i).padStart(2, "0")} - A Title`,
        `2020-01-${String(30 - i).padStart(2, "0")}`,
        GiB,
      ),
    );
    const t = await open(80, 24, fakeDeps(many));
    let frame = await press(t, () => t.mockInput.pressKey("\x1b[6~"));
    expect(selectedLine(frame)).toContain("Author 10");
    frame = await press(t, () => t.mockInput.pressKey("\x1b[6~"));
    expect(selectedLine(frame)).toContain("Author 20");
    // scrolled: the first books are no longer shown
    expect(frame).not.toContain("Author 00");
    frame = await press(t, () => t.mockInput.pressKey("\x1b[5~"));
    expect(selectedLine(frame)).toContain("Author 10");
  });

  test("each view keeps its own selection", async () => {
    const t = await open();
    await press(t, () => t.mockInput.pressArrow("down"));
    const frame = await press(
      t,
      () => t.mockInput.pressTab(),
      () => t.mockInput.pressArrow("down"),
      () => t.mockInput.pressTab({ shift: true }),
    );
    expect(selectedLine(frame)).toContain("Alastair Reynolds");
  });

  // The list is the pane less its borders and the selection bar: 3 columns.
  test.each([
    [65, true, true],
    [64, true, false],
    [55, true, false],
    [54, false, false],
  ])(
    "at %p columns: date %p, size %p (size from 62, date from 52 list columns)",
    async (width, date, size) => {
      const t = await open(width, 24);
      const line = bookLines(t.captureCharFrame())[1]!;
      expect(line).toContain("Reynolds");
      expect(line.includes("2023-11-20")).toBe(date);
      expect(line.includes("1.9G")).toBe(size);
      expect(line).toContain("◆");
    },
  );

  test("q quits", async () => {
    const t = await open();
    await press(t, () => t.mockInput.pressKey("q"));
    expect(t.renderer.isDestroyed).toBe(true);
  });

  test("Ctrl+C quits while the queue is stopped", async () => {
    const t = await open();
    await press(t, () => t.mockInput.pressCtrlC());
    expect(t.renderer.isDestroyed).toBe(true);
  });
});
