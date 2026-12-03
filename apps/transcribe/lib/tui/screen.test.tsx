/** @jsxImportSource @opentui/react */
import { afterEach, describe, expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { act } from "react";
import type { After, TranscribeTuiDeps } from "./deps.ts";
import { MESSAGE_FADE_MS } from "./detail.ts";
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

/** A duration probe whose calls wait until the test settles them. */
function deferredProbe() {
  const calls: Array<{
    path: string;
    resolve: (sec: number | null) => void;
    reject: (e: Error) => void;
  }> = [];
  const probe = (path: string) =>
    new Promise<number | null>((resolve, reject) =>
      calls.push({ path, resolve, reject }),
    );
  return { calls, probe };
}

/** Timers that fire only when the test advances the clock. */
function fakeClock() {
  let now = 0;
  let timers: Array<{ at: number; fn: () => void }> = [];
  const after: After = (ms, fn) => {
    const timer = { at: now + ms, fn };
    timers.push(timer);
    return () => {
      timers = timers.filter((x) => x !== timer);
    };
  };
  const advance = (ms: number) => {
    now += ms;
    const due = timers.filter((x) => x.at <= now).sort((a, b) => a.at - b.at);
    timers = timers.filter((x) => x.at > now);
    for (const x of due) x.fn();
  };
  return { after, advance };
}

function fakeDeps(
  books: Book[] = BOOKS,
  probeDuration: (path: string) => Promise<number | null> = () =>
    new Promise(() => {}),
  clock = fakeClock(),
): TranscribeTuiDeps {
  return {
    after: clock.after,
    library: {
      load: () => ({
        books: books.map((b) => ({ ...b })),
        totals: { m4b: 1001, epub: 592, vtt: 284 },
      }),
      probeDuration,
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
/** The views box rows that list books: the selection bar, a three-column
 * mark (blank, `•`, or a Queue number), then the name. */
const bookLines = (frame: string) =>
  rows(frame).filter((r) => /^│[▌ ][ \d][ \d•] \S/.test(r));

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

/** A lone Esc reaches the screen only after the input parser's short wait
 * for a longer escape sequence. */
const escape = (t: Awaited<ReturnType<typeof testRender>>) => async () => {
  t.mockInput.pressEscape();
  await Bun.sleep(50);
};

const selectedLine = (frame: string) =>
  rows(frame).find((r) => r.startsWith("│▌"));

// Matches the prototype's layout A, except the legend's S, which comes with
// the key it names (#90). At 80 columns the legend drops d first.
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
  "│ queue empty · ⏎ queues the selected book                                     │",
  "│                                                                              │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
  " ⏎ queue/unqueue  A add all  / search  e ebook  o sort  Tab view  q quit",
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

const tabsLine = (frame: string) =>
  rows(frame).find((r) => r.startsWith("╭─ Untranscribed"));
const filterLine = (frame: string) =>
  rows(frame).find((r) => r.startsWith("│ / "));
const legendLine = (frame: string) => rows(frame).filter(Boolean).at(-1);
const firstBook = (frame: string) => bookLines(frame)[0];

describe("finding books", () => {
  test("/ filters as you type; ⏎ ends typing; Esc then clears the search", async () => {
    const t = await open();
    let frame = await press(t, () => t.mockInput.pressKey("/"));
    expect(filterLine(frame)).toContain("│ / ▌   ebook required");
    expect(legendLine(frame)).toBe(" ⏎ done  Esc done  ⌫ erase");

    frame = await press(t, () => t.mockInput.typeText("CULTURE"));
    expect(filterLine(frame)).toContain("│ / CULTURE▌   ebook required");
    expect(bookLines(frame)).toHaveLength(1);
    expect(firstBook(frame)).toContain("Iain M. Banks - Culture 08 - Matter");
    expect(tabsLine(frame)).toContain("Untranscribed (1)");
    // the Books totals stay unfiltered
    expect(frame).toContain("epub&!vtt 3");

    frame = await press(t, () => t.mockInput.pressBackspace());
    expect(filterLine(frame)).toContain("│ / CULTUR▌");

    frame = await press(t, () => t.mockInput.pressEnter());
    expect(filterLine(frame)).toContain("│ / CULTUR   ebook required");
    expect(legendLine(frame)).toContain("/ search");
    expect(bookLines(frame)).toHaveLength(1);

    frame = await press(t, escape(t));
    expect(filterLine(frame)).toContain("│ / search   ebook required");
    expect(bookLines(frame)).toHaveLength(3);
  });

  test("Esc also ends typing, keeping the search; typing resets the selection", async () => {
    const t = await open();
    await press(t, () => t.mockInput.pressArrow("down"));
    let frame = await press(
      t,
      () => t.mockInput.pressKey("/"),
      () => t.mockInput.typeText("s"),
    );
    expect(selectedLine(frame)).toContain("Iain M. Banks");
    frame = await press(t, escape(t));
    expect(filterLine(frame)).toContain("│ / s   ebook required");
    frame = await press(t, escape(t));
    expect(filterLine(frame)).toContain("│ / search");
  });

  test("each word must match; keys like q are typed, not obeyed", async () => {
    const t = await open();
    let frame = await press(
      t,
      () => t.mockInput.pressKey("/"),
      () => t.mockInput.typeText("matter banks"),
    );
    expect(bookLines(frame)).toHaveLength(1);
    frame = await press(t, () => t.mockInput.typeText(" q"));
    expect(t.renderer.isDestroyed).toBe(false);
    expect(frame).toContain("No books match");
    expect(tabsLine(frame)).toContain("Untranscribed (0)");
  });

  test("e toggles the ebook filter; the tab count follows, the Books totals do not", async () => {
    const t = await open();
    let frame = await press(t, () => t.mockInput.pressKey("e"));
    expect(filterLine(frame)).toContain("ebook any");
    expect(tabsLine(frame)).toContain("Untranscribed (4)");
    expect(frame).toContain("epub&!vtt 3");
    const anon = bookLines(frame).find((r) => r.includes("No Ebook Here"))!;
    expect(anon).not.toContain("◆");
    frame = await press(t, () => t.mockInput.pressKey("e"));
    expect(filterLine(frame)).toContain("ebook required");
    expect(tabsLine(frame)).toContain("Untranscribed (3)");
  });

  test("o cycles the sort: newest, oldest, a-z, z-a", async () => {
    const t = await open();
    const seen: Array<[string | undefined, string | undefined]> = [];
    let frame = t.captureCharFrame();
    for (let i = 0; i < 5; i++) {
      seen.push([
        filterLine(frame)?.match(/sort (\S+)/)?.[1],
        firstBook(frame)?.match(/^│[▌ ] {3}(\S+)/)?.[1],
      ]);
      frame = await press(t, () => t.mockInput.pressKey("o"));
    }
    expect(seen).toEqual([
      ["newest", "Iain"],
      ["oldest", "Ursula"],
      ["a-z", "Alastair"],
      ["z-a", "Ursula"],
      ["newest", "Iain"],
    ]);
  });

  test("d shows durations probed in the background: … pending, ? failed", async () => {
    const { calls, probe } = deferredProbe();
    const t = await open(80, 24, fakeDeps(BOOKS, probe));
    let frame = await press(t, () => t.mockInput.pressKey("d"));
    expect(calls).toHaveLength(3);
    expect(filterLine(frame)).toContain("sort newest   duration probing 0/3");
    expect(bookLines(frame).every((r) => r.endsWith("  … │"))).toBe(true);

    // the screen keeps working while probes are pending
    frame = await press(t, () => t.mockInput.pressArrow("down"));
    expect(selectedLine(frame)).toContain("Alastair Reynolds");

    const settle = (path: string, sec: number | null | Error) => () => {
      const call = calls.find((c) => c.path.includes(path))!;
      if (sec instanceof Error) call.reject(sec);
      else call.resolve(sec);
    };
    frame = await press(t, settle("Matter", 61_320));
    expect(filterLine(frame)).toContain("duration probing 1/3");
    expect(bookLines(frame)[0]).toMatch(/ 1\.1G {2}17h02m │$/);

    frame = await press(t, settle("Revelation", null));
    expect(bookLines(frame)[1]).toMatch(/ 1\.9G {7}\? │$/);
    frame = await press(t, settle("Dispossessed", new Error("ffprobe")));
    expect(bookLines(frame)[2]).toMatch(/ 512M {7}\? │$/);
    expect(filterLine(frame)).toContain("sort newest   duration on");

    // d hides the column; showing it again probes nothing new
    frame = await press(t, () => t.mockInput.pressKey("d"));
    expect(filterLine(frame)).not.toContain("duration");
    expect(bookLines(frame)[0]).toMatch(/ 1\.1G │$/);
    frame = await press(t, () => t.mockInput.pressKey("d"));
    expect(filterLine(frame)).toContain("duration on");
    expect(calls).toHaveLength(3);
  });

  test("durations are probed four at a time", async () => {
    const { calls, probe } = deferredProbe();
    const many = Array.from({ length: 6 }, (_, i) =>
      book(`Author ${i} - A Title`, `2020-01-0${i + 1}`, GiB),
    );
    const t = await open(80, 24, fakeDeps(many, probe));
    await press(t, () => t.mockInput.pressKey("d"));
    expect(calls).toHaveLength(4);
    const frame = await press(t, () => calls[0]!.resolve(60));
    expect(calls).toHaveLength(5);
    expect(filterLine(frame)).toContain("duration probing 1/6");
  });

  // The list is the pane less its borders and the selection bar: 3 columns.
  test.each([
    [73, true],
    [72, false],
  ])(
    "at %p columns the duration column shows: %p (from 70 list columns)",
    async (width, shown) => {
      const t = await open(
        width,
        24,
        fakeDeps(BOOKS, async () => 3600),
      );
      const frame = await press(t, () => t.mockInput.pressKey("d"));
      expect(filterLine(frame)).toContain("duration on");
      expect(bookLines(frame)[0]!.includes("1h00m")).toBe(shown);
      expect(bookLines(frame)[0]).toContain("1.1G");
    },
  );
});

/** The line between the views box and the run box. */
const detailLine = (frame: string) => {
  const r = rows(frame);
  return r[r.findIndex((x) => x.startsWith("╭─  ■")) - 1];
};
/** The run box's first inner line. */
const runLine = (frame: string) => {
  const r = rows(frame);
  return r[r.findIndex((x) => x.startsWith("╭─  ■")) + 1];
};
const enter = (t: Awaited<ReturnType<typeof testRender>>) => () =>
  t.mockInput.pressEnter();
const key = (t: Awaited<ReturnType<typeof testRender>>, k: string) => () =>
  t.mockInput.pressKey(k);

describe("the transcription queue", () => {
  test("⏎ queues the selected book, marks it •, says so and moves down", async () => {
    const t = await open();
    const frame = await press(t, enter(t));
    expect(bookLines(frame)).toEqual([
      "│  • Iain M. Banks - Culture 08 - Matter                    ◆ 2024-03-01  1.1G │",
      "│▌   Alastair Reynolds - …ation Space 01 - Revelation Space ◆ 2023-11-20  1.9G │",
      "│    Ursula K. Le Guin - The Dispossessed                   ◆ 2022-06-15  512M │",
    ]);
    expect(detailLine(frame)).toBe(
      " · Queued Iain M. Banks - Culture 08 - Matter",
    );
    expect(tabsLine(frame)).toContain("─ Queue (1) ─");
    expect(runLine(frame)).toBe(
      "│ 1 waiting · S to start                                                       │",
    );
  });

  test("⏎ ⏎ ↓ ⏎ queues the first, second and fourth books", async () => {
    const many = Array.from({ length: 5 }, (_, i) =>
      book(`Author ${i} - A Title`, `2020-01-0${9 - i}`, GiB),
    );
    const t = await open(80, 24, fakeDeps(many));
    let frame = await press(
      t,
      enter(t),
      enter(t),
      () => t.mockInput.pressArrow("down"),
      enter(t),
    );
    expect(bookLines(frame).map((r) => r.slice(0, 13))).toEqual([
      "│  • Author 0",
      "│  • Author 1",
      "│    Author 2",
      "│  • Author 3",
      "│▌   Author 4",
    ]);
    expect(tabsLine(frame)).toContain("─ Queue (3) ─");
    frame = await press(t, () => t.mockInput.pressTab());
    expect(bookLines(frame).map((r) => r.slice(0, 13))).toEqual([
      "│▌ 1 Author 0",
      "│  2 Author 1",
      "│  3 Author 3",
    ]);
  });

  test("⏎ on a queued book unqueues it", async () => {
    const t = await open();
    const frame = await press(
      t,
      enter(t),
      () => t.mockInput.pressArrow("up"),
      enter(t),
    );
    expect(detailLine(frame)).toBe(
      " · Unqueued Iain M. Banks - Culture 08 - Matter",
    );
    expect(frame).not.toContain(" • ");
    expect(tabsLine(frame)).toContain("─ Queue (0) ─");
    expect(runLine(frame)).toContain(
      "│ queue empty · ⏎ queues the selected book ",
    );
  });

  test("the Queue view numbers waiting books in order; Del and ⌫ remove the selected one", async () => {
    const t = await open();
    await press(t, key(t, "o"), key(t, "o")); // a-z: Alastair, Iain, Ursula
    await press(t, enter(t), enter(t), enter(t));
    let frame = await press(t, () => t.mockInput.pressTab());
    expect(bookLines(frame)).toEqual([
      "│▌ 1 Alastair Reynolds - …ation Space 01 - Revelation Space ◆ 2023-11-20  1.9G │",
      "│  2 Iain M. Banks - Culture 08 - Matter                    ◆ 2024-03-01  1.1G │",
      "│  3 Ursula K. Le Guin - The Dispossessed                   ◆ 2022-06-15  512M │",
    ]);
    expect(legendLine(frame)).toBe(" Del remove  Tab view  q quit");

    frame = await press(t, () => t.mockInput.pressArrow("down"));
    expect(selectedLine(frame)).toContain("Iain M. Banks");
    frame = await press(t, () => t.mockInput.pressKey("\x1b[3~")); // Del
    expect(bookLines(frame).map((r) => r.slice(0, 15))).toEqual([
      "│  1 Alastair R",
      "│▌ 2 Ursula K. ",
    ]);
    expect(tabsLine(frame)).toContain("─ Queue (2) ─");

    // ⌫ on the last row: the selection moves up to the new last row
    frame = await press(t, () => t.mockInput.pressBackspace());
    expect(bookLines(frame).map((r) => r.slice(0, 15))).toEqual([
      "│▌ 1 Alastair R",
    ]);
    expect(runLine(frame)).toContain("│ 1 waiting · S to start ");

    // the removed books lose their mark in Untranscribed
    frame = await press(t, () => t.mockInput.pressTab({ shift: true }));
    expect(bookLines(frame).filter((r) => r.includes(" • "))).toHaveLength(1);
  });

  test("A asks first, with the count, then adds every shown book not queued", async () => {
    const t = await open();
    let frame = await press(t, enter(t), key(t, "A"));
    expect(detailLine(frame)).toBe(" ? Add 2 books to the queue?");
    expect(legendLine(frame)).toBe(" ⏎ yes  Esc no");

    // other keys wait for the answer
    frame = await press(t, () => t.mockInput.pressTab(), key(t, "q"));
    expect(t.renderer.isDestroyed).toBe(false);
    expect(tabsLine(frame)).toContain("─ Queue (1) ─");
    expect(detailLine(frame)).toBe(" ? Add 2 books to the queue?");

    frame = await press(t, enter(t));
    expect(detailLine(frame)).toBe(" · Queued 2 books");
    expect(tabsLine(frame)).toContain("─ Queue (3) ─");
    expect(bookLines(frame).every((r) => r.includes(" • "))).toBe(true);
    expect(legendLine(frame)).toContain("⏎ queue/unqueue");
    // ⏎ answered the question; it did not also unqueue the selected book
    expect(runLine(frame)).toContain("│ 3 waiting · S to start ");

    frame = await press(t, key(t, "A"));
    expect(detailLine(frame)).toBe(" · Nothing to add");
  });

  test("A then Esc adds nothing; A adds only the shown books", async () => {
    const t = await open();
    let frame = await press(t, key(t, "A"), escape(t));
    expect(detailLine(frame)).toBe(" Iain M. Banks - Culture 08 - Matter");
    expect(tabsLine(frame)).toContain("─ Queue (0) ─");
    // Esc answered the question; it did not also clear the search
    frame = await press(
      t,
      key(t, "/"),
      () => t.mockInput.typeText("culture"),
      enter(t),
      key(t, "A"),
    );
    expect(detailLine(frame)).toBe(" ? Add 1 books to the queue?");
    frame = await press(t, escape(t));
    expect(filterLine(frame)).toContain("│ / culture   ebook");
    frame = await press(t, key(t, "A"), enter(t));
    expect(tabsLine(frame)).toContain("─ Queue (1) ─");
  });

  test("one-line run box below 18 rows", async () => {
    const t = await open(80, 17);
    const r = rows(t.captureCharFrame());
    const top = r.findIndex((x) => x.startsWith("╭─  ■"));
    expect(r[top + 1]).toContain("│ queue empty · ⏎ queues the selected book ");
    expect(r[top + 2]).toMatch(/^╰─+╯$/);
  });

  test(`messages fade after ${MESSAGE_FADE_MS} ms; a newer one restarts the wait`, async () => {
    const clock = fakeClock();
    const t = await open(80, 24, fakeDeps(BOOKS, undefined, clock));
    let frame = await press(t, enter(t));
    expect(detailLine(frame)).toBe(
      " · Queued Iain M. Banks - Culture 08 - Matter",
    );
    await press(t, () => clock.advance(MESSAGE_FADE_MS - 500));
    frame = await press(t, enter(t));
    expect(detailLine(frame)).toContain(" · Queued Alastair");
    frame = await press(t, () => clock.advance(MESSAGE_FADE_MS - 1));
    expect(detailLine(frame)).toContain(" · Queued Alastair");
    frame = await press(t, () => clock.advance(1));
    expect(detailLine(frame)).toBe(" Ursula K. Le Guin - The Dispossessed");
  });
});
