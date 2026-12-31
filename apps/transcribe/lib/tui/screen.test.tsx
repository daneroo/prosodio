/** @jsxImportSource @opentui/react */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";

import { testRender } from "@opentui/react/test-utils";
import { act } from "react";

import { config } from "../config.ts";
import type { After, TranscribeTuiDeps } from "./deps.ts";
import { MESSAGE_FADE_MS } from "./detail.ts";
import type { Book, Storage, Transcript, TranscribedBook } from "./library.ts";
import { MIN_PANE, RUN_BOX_TWO_LINES_MIN_HEIGHT, Screen } from "./screen.tsx";
import {
  type BookRun,
  BookRunError,
  type Progress,
  type TranscribeBook,
} from "./transcribe-book.ts";
import { COLUMN_MIN_WIDTH, TRANSCRIBED_COLUMN_MIN_WIDTH } from "./views.tsx";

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
const transcribedBook = (
  name: string,
  generated: string | null,
  audioSec: number | null,
  elapsedSec: number | null,
  hasEbook = true,
): TranscribedBook => ({
  ...book(name, "2020-01-01", GiB, hasEbook),
  transcript: {
    generatedMs: generated === null ? null : Date.parse(generated),
    audioSec,
    elapsedSec,
  },
});

const TAO = "Terence Tao - Six Math Essentials";
const BAILEY = "Elisabeth Tova Bailey - The Sound of a Wild Snail Eating";
const PHLEBAS = "Iain M. Banks - Culture 01 - Consider Phlebas";
/** The library's transcribed books, not in order: Tao newest, then Bailey,
 * the one without an ebook, and one whose provenance cannot be read. */
const TRANSCRIBED: TranscribedBook[] = [
  transcribedBook(BAILEY, "2026-12-03T01:30:00Z", 11_400, 158),
  transcribedBook(PHLEBAS, null, null, null),
  transcribedBook(TAO, "2026-12-03T02:07:14.949Z", 6157.154558, 91.825),
  transcribedBook("Anonymous - Demo", "2026-12-02T10:00:00Z", 3600, 60, false),
];
/** What a run in this session reports by default: 17h02m in 14m, 73×. */
const SESSION_TRANSCRIPT: Transcript = {
  generatedMs: Date.parse("2026-12-03T12:00:00Z"),
  audioSec: 61_320,
  elapsedSec: 840,
};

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

/** A clock and timers that move only when the test advances them. */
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
  return { now: () => now, after, advance };
}

/** A transcription that reports progress, then succeeds or fails when the
 * test says, or waits until aborted. `fail` rejects as the book transcription
 * adapter does, with the run's work; `crash` with an error from elsewhere. */
function fakeTranscription() {
  const calls: Array<{
    book: Book;
    signal: AbortSignal;
    progress: (p: Progress) => void;
    succeed: (transcript?: Transcript) => void;
    fail: (workDir: string) => void;
    crash: () => void;
  }> = [];
  const transcribeBook: TranscribeBook = (book, { onProgress, signal }) =>
    new Promise<BookRun>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      calls.push({
        book,
        signal,
        progress: onProgress,
        succeed: (transcript = SESSION_TRANSCRIPT) =>
          resolve({
            workDir: `/work/${book.name}`,
            outputPath: `/output/${book.name}.vtt`,
            wavCachePaths: [`/cache/${book.name}.wav`],
            transcript,
          }),
        fail: (workDir) => reject(new BookRunError(workDir, new Error("x"))),
        crash: () => reject(new Error("no run")),
      });
    });
  return { calls, transcribeBook };
}

const NO_STORAGE: Storage = {
  cache: { count: 0, bytes: 0 },
  work: { count: 0, bytes: 0 },
};

/** The transcription cache and transcription work as the fake library
 * measures them (a test sets `usage` to stand for files coming and going),
 * and the cleaning it was asked to do. With `holdClean`, cleaning waits until
 * the test calls `finishClean`. */
function fakeStorage() {
  const store = {
    usage: STORAGE,
    measured: 0,
    cleans: 0,
    cleanedRuns: [] as BookRun[],
    holdClean: false,
    finishClean: () => {},
    storage: () => {
      store.measured++;
      return store.usage;
    },
    clean: () =>
      new Promise<void>((resolve) => {
        store.cleans++;
        store.finishClean = () => {
          store.usage = NO_STORAGE;
          resolve();
        };
        if (!store.holdClean) store.finishClean();
      }),
    cleanRun: async (run: BookRun) => {
      store.cleanedRuns.push(run);
    },
  };
  return store;
}

function fakeDeps(
  books: Book[] = BOOKS,
  probeDuration: (path: string) => Promise<number | null> = () =>
    new Promise(() => {}),
  clock = fakeClock(),
  transcription = fakeTranscription(),
  store = fakeStorage(),
  transcribed: TranscribedBook[] = TRANSCRIBED,
): TranscribeTuiDeps {
  return {
    now: clock.now,
    after: clock.after,
    transcribeBook: transcription.transcribeBook,
    library: {
      load: () => ({
        books: books.map((b) => ({ ...b })),
        transcribed: transcribed.map((b) => ({ ...b })),
        totals: { m4b: 1001, epub: 592, vtt: 284 },
      }),
      probeDuration,
      storage: store.storage,
      clean: store.clean,
      cleanRun: store.cleanRun,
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
  // As in main.tsx: the screen handles Ctrl+C itself.
  current = await testRender(<Screen deps={deps} />, {
    width,
    height,
    exitOnCtrlC: false,
  });
  await current.renderOnce();
  return current;
}

/** The frame's rows, right-trimmed. */
const rows = (frame: string) => frame.split("\n").map((r) => r.trimEnd());
/** The views box rows that list books: the selection bar, a three-column
 * mark (blank, `▶`, `•`, `✗`, or a Queue number), then the name. */
const bookLines = (frame: string) =>
  rows(frame).filter((r) => /^│[▌ ][ \d][ \d•▶✗] \S/.test(r));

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

// Matches the prototype's layout A. At 80 columns the legend drops d, then q.
const FRAME_80x24 = [
  "╭─ ¶) Prosodio Transcribe ─────────────────────────────────────────────────────╮",
  "│ Books m4b 1,001  ·  epub 592  ·  vtt 284  ·  epub&!vtt 3                     │",
  "│ Clean 67.5G · 12.5G  X clean  T auto on                                      │",
  "╰──────────────────────────────────────────────────────────────────────────────╯",
  "╭─ Untranscribed (3) ─ Queue (0) ─ Failed (0) ─ Transcribed (3) ───────────────╮",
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
  " ⏎ queue/unqueue  A add all  / search  e ebook  o sort  S start  Tab view",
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
    expect(tabsLine(frame)).toContain("─ Transcribed (3) ─");
    expect(firstBook(frame)).toContain(TAO);
    frame = await press(t, () => t.mockInput.pressTab());
    expect(bookLines(frame)).toHaveLength(3);
    expect(firstBook(frame)).toContain("Matter");
    frame = await press(t, () => t.mockInput.pressTab({ shift: true }));
    expect(firstBook(frame)).toContain(TAO);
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

/** The run box's top edge, by its status badge. */
const runTop = (frame: string) =>
  rows(frame).findIndex((x) => x.startsWith("╭─  ■") || x.startsWith("╭─  ▶"));
/** The line between the views box and the run box. */
const detailLine = (frame: string) => rows(frame)[runTop(frame) - 1];
/** The run box's first inner line. */
const runLine = (frame: string) => rows(frame)[runTop(frame) + 1];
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
    expect(legendLine(frame)).toBe(" Del remove  S start  Tab view  q quit");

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

/** The run box: its top edge and inner lines. */
const runBox = (frame: string) => {
  const r = rows(frame);
  const top = runTop(frame);
  return r.slice(top, top + 3);
};
const hexOf = (c: { r: number; g: number; b: number }) =>
  "#" +
  [c.r, c.g, c.b]
    .map((x) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
/** The colour of the run box's top-left corner. */
const runBorder = (t: Awaited<ReturnType<typeof testRender>>) => {
  const lines = t.captureSpans().lines;
  const top = runTop(t.captureCharFrame());
  return hexOf(lines[top]!.spans.find((sp) => sp.text.startsWith("╭"))!.fg);
};

/** A screen with fake transcription and clock, the first `n` books shown
 * (newest first: Matter, Revelation Space, The Dispossessed) queued. */
async function running(n: number, width = 80, height = 24) {
  const clock = fakeClock();
  const tx = fakeTranscription();
  const store = fakeStorage();
  // Queue at a full size: a too-small pane takes no keys but S.
  const t = await open(80, 24, fakeDeps(BOOKS, undefined, clock, tx, store));
  for (let i = 0; i < n; i++) await press(t, enter(t));
  for (let i = 0; i < n; i++)
    await press(t, () => t.mockInput.pressArrow("up"));
  if (width !== 80 || height !== 24)
    await press(t, () => t.resize(width, height));
  return { t, clock, tx, calls: tx.calls, store };
}
const MATTER = "Iain M. Banks - Culture 08 - Matter";
/** A run box line after its progress bar. */
const afterBar = (line: string) => line.replace(/^│ [━─]+/, "");
const REVELATION = "Alastair Reynolds - Revelation Space 01 - Revelation Space";

describe("running the transcription queue", () => {
  test("S on an empty queue gives a hint and stays stopped", async () => {
    const { t, calls } = await running(0);
    const frame = await press(t, key(t, "S"));
    expect(detailLine(frame)).toBe(" · Queue is empty · add books with ⏎ or A");
    expect(runBox(frame)[0]).toContain("■ STOPPED");
    expect(calls).toHaveLength(0);
  });

  test("S starts: green RUNNING box, ▶ on the book, its step, bar and percent", async () => {
    const { t, calls } = await running(2);
    expect(runBorder(t)).toBe("#3b4261");
    const frame = await press(t, key(t, "S"));
    expect(calls.map((c) => c.book.name)).toEqual([MATTER]);
    expect(runBox(frame)).toEqual([
      "╭─  ▶ RUNNING  ──────────────────────────────────────────── done 0 · failed 0 ─╮",
      "│ Iain M. Banks - Culture 08 - Matter                    converting to WAV 1/1 │",
      "│ ───────────────────────────────────────────────────────────────────   0%  0s │",
    ]);
    expect(runBorder(t)).toBe("#9ece6a");
    expect(bookLines(frame)[0]).toStartWith("│▌ ▶ Iain M. Banks");
    expect(bookLines(frame)[1]).toStartWith("│  • Alastair Reynolds");
    expect(tabsLine(frame)).toContain("─ Queue (1) ─");
    expect(legendLine(frame)).toContain(" S stop ");
  });

  test("progress: the bar, percent and elapsed time; the estimate only past 3%", async () => {
    const { t, clock, calls } = await running(1);
    await press(t, key(t, "S"));
    const run = calls[0]!;
    let frame = await press(t, () => {
      clock.advance(10_000);
      run.progress({ step: "to-wav", percent: 50 });
    });
    expect(runBox(frame)[2]).toBe(
      `│ ${"━".repeat(27)}${"─".repeat(27)}  50%  10s · ~10s left │`,
    );

    // a new step restarts elapsed time; no estimate up to 3%
    frame = await press(t, () => {
      clock.advance(5_000);
      run.progress({ step: "transcribe", percent: 0 });
    });
    expect(runBox(frame)[1]).toMatch(/Matter +transcribing 1\/1 │$/);
    frame = await press(t, () => {
      clock.advance(30_000);
      run.progress({ step: "transcribe", percent: 3 });
    });
    expect(afterBar(runBox(frame)[2]!)).toBe("   3%  30s │");
    // elapsed time moves with the clock, without progress
    frame = await press(t, () => clock.advance(30_000));
    expect(afterBar(runBox(frame)[2]!)).toBe("   3%  1m00s │");
    frame = await press(t, () =>
      run.progress({ step: "transcribe", percent: 10 }),
    );
    expect(afterBar(runBox(frame)[2]!)).toBe("  10%  1m00s · ~9m00s left │");
    // an unknown percent
    frame = await press(t, () =>
      run.progress({ step: "transcribe", percent: null }),
    );
    expect(afterBar(runBox(frame)[2]!)).toBe("    …  1m00s │");
  });

  test("a finished book leaves Untranscribed, the vtt total grows, the next starts", async () => {
    const { t, calls } = await running(2);
    await press(t, key(t, "S"));
    const frame = await press(t, () => calls[0]!.succeed());
    expect(detailLine(frame)).toBe(WRITTEN_CLEANED);
    expect(frame).toContain("vtt 285");
    expect(frame).toContain("epub&!vtt 2");
    expect(tabsLine(frame)).toContain("Untranscribed (2) ─ Queue (0) ─");
    expect(frame).not.toContain("Matter");
    expect(calls.map((c) => c.book.name)).toEqual([MATTER, REVELATION]);
    expect(runBox(frame)[0]).toContain(" done 1 · failed 0 ");
    expect(runBox(frame)[1]).toContain("Alastair Reynolds");
  });

  test("the queue stops by itself when it empties", async () => {
    const { t, calls } = await running(1);
    await press(t, key(t, "S"));
    const frame = await press(t, () => calls[0]!.succeed());
    expect(runBox(frame)).toEqual([
      "╭─  ■ STOPPED  ──────────────────────────────────────────── done 1 · failed 0 ─╮",
      "│ queue empty · ⏎ queues the selected book                                     │",
      "│                                                                              │",
    ]);
    expect(legendLine(frame)).toContain(" S start ");
  });

  test("S while running stops after the current book", async () => {
    const { t, calls } = await running(2);
    await press(t, key(t, "S"));
    let frame = await press(t, key(t, "S"));
    expect(runBox(frame)[0]).toContain("■ STOPPING");
    expect(runBorder(t)).toBe("#e0af68");
    expect(detailLine(frame)).toBe(
      " · Stopping after this book · S again stops now",
    );
    expect(legendLine(frame)).toContain(" S stop now ");
    expect(calls[0]!.signal.aborted).toBe(false);

    frame = await press(t, () => calls[0]!.succeed());
    expect(runBox(frame)[0]).toContain("■ STOPPED");
    expect(runBox(frame)[0]).toContain(" done 1 · failed 0 ");
    expect(runLine(frame)).toContain("│ 1 waiting · S to start ");
    expect(calls).toHaveLength(1);
  });

  test("S while stopping stops now: the run is aborted, the book back in front", async () => {
    const { t, calls } = await running(2);
    await press(t, key(t, "S"), key(t, "S"));
    let frame = await press(t, key(t, "S"));
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(detailLine(frame)).toBe(
      " · Stopped now · interrupted book is back in the queue",
    );
    expect(runBox(frame)[0]).toContain("■ STOPPED");
    expect(runBox(frame)[0]).toContain(" done 0 · failed 0 ");
    expect(runLine(frame)).toContain("│ 2 waiting · S to start ");
    frame = await press(t, () => t.mockInput.pressTab());
    expect(bookLines(frame).map((r) => r.slice(0, 20))).toEqual([
      "│▌ 1 Iain M. Banks -",
      "│  2 Alastair Reynol",
    ]);
    // starting again takes the interrupted book first
    await press(t, key(t, "S"));
    expect(calls.map((c) => c.book.name)).toEqual([MATTER, MATTER]);
  });

  test("⏎ on the book being transcribed says so instead of acting", async () => {
    const { t } = await running(1);
    await press(t, key(t, "S"));
    const frame = await press(t, enter(t));
    expect(detailLine(frame)).toBe(" · Being transcribed · S stops the queue");
    expect(selectedLine(frame)).toStartWith("│▌ ▶ Iain M. Banks");
    expect(tabsLine(frame)).toContain("─ Queue (0) ─");
    // A skips it too
    expect(await press(t, key(t, "A"))).toContain(
      " ? Add 2 books to the queue?",
    );
  });

  test("q is refused while a book is transcribed", async () => {
    const { t, calls } = await running(1);
    await press(t, key(t, "S"));
    const frame = await press(t, key(t, "q"));
    expect(t.renderer.isDestroyed).toBe(false);
    expect(detailLine(frame)).toBe(
      " · A book is running · stop the queue first (S)",
    );
    await press(t, () => calls[0]!.succeed(), key(t, "q"));
    expect(t.renderer.isDestroyed).toBe(true);
  });

  test("Ctrl+C acts like S while running or stopping, and quits when stopped", async () => {
    const { t, calls } = await running(1);
    await press(t, key(t, "S"));
    let frame = await press(t, () => t.mockInput.pressCtrlC());
    expect(runBox(frame)[0]).toContain("■ STOPPING");
    frame = await press(t, () => t.mockInput.pressCtrlC());
    expect(runBox(frame)[0]).toContain("■ STOPPED");
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(t.renderer.isDestroyed).toBe(false);
    await press(t, () => t.mockInput.pressCtrlC());
    expect(t.renderer.isDestroyed).toBe(true);
  });
});

describe("failures", () => {
  const tab = (t: Awaited<ReturnType<typeof testRender>>) => () =>
    t.mockInput.pressTab();

  test("a failure: counted, ✗ in Untranscribed, the next book starts", async () => {
    const { t, calls } = await running(2);
    await press(t, key(t, "S"));
    const frame = await press(t, () => calls[0]!.fail("/work/matter"));
    expect(detailLine(frame)).toBe(" · Book failed · next book");
    expect(runBox(frame)[0]).toContain("▶ RUNNING");
    expect(runBox(frame)[0]).toContain(" done 0 · failed 1 ");
    expect(runBox(frame)[1]).toContain("Alastair Reynolds");
    expect(calls.map((c) => c.book.name)).toEqual([MATTER, REVELATION]);
    expect(tabsLine(frame)).toContain(
      "─ Untranscribed (3) ─ Queue (0) ─ Failed (1) ─",
    );
    expect(bookLines(frame).map((r) => r.slice(0, 20))).toEqual([
      "│▌ ✗ Iain M. Banks -",
      "│  ▶ Alastair Reynol",
      "│    Ursula K. Le Gu",
    ]);
    expect(frame).toContain("vtt 284");
  });

  test("the Failed view lists ✗ and the name; the detail line shows the kept work", async () => {
    const { t, clock, calls } = await running(2);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter-run"));
    let frame = await press(t, () => calls[1]!.fail("/work/revelation-run"));
    expect(detailLine(frame)).toBe(" · Book failed");
    expect(runBox(frame)[0]).toContain("■ STOPPED");
    frame = await press(t, tab(t), tab(t));
    expect(tabsLine(frame)).toContain("─ Failed (2) ─");
    expect(bookLines(frame)).toEqual([
      `│▌ ✗ ${MATTER.padEnd(72)}  │`,
      `│  ✗ ${REVELATION.padEnd(72)}  │`,
    ]);
    // the message comes first, then the selected failure's work
    expect(detailLine(frame)).toBe(" · Book failed");
    frame = await press(t, () => clock.advance(MESSAGE_FADE_MS));
    expect(detailLine(frame)).toBe(" work /work/matter-run");
    frame = await press(t, () => t.mockInput.pressArrow("down"));
    expect(detailLine(frame)).toBe(" work /work/revelation-run");
    expect(legendLine(frame)).toBe(" S start  Tab view  q quit");
  });

  test("Failed rows shorten names to the width", async () => {
    const { t, calls } = await running(2, 50, 24);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter"));
    await press(t, () => calls[1]!.fail("/work/revelation"));
    const frame = await press(t, tab(t), tab(t));
    expect(bookLines(frame)).toEqual([
      "│▌ ✗ Iain M. Banks - Culture 08 - Matter         │",
      "│  ✗ …Reynolds - …ce 01 - Revelation Space       │",
    ]);
  });

  test("a work folder inside the repository shows relative to its root", async () => {
    const { t, clock, calls } = await running(1);
    const workDir = join(config.repoRoot, "data/transcribe/work/matter-run");
    await press(t, key(t, "S"), () => calls[0]!.fail(workDir));
    const frame = await press(t, tab(t), tab(t), () =>
      clock.advance(MESSAGE_FADE_MS),
    );
    expect(detailLine(frame)).toBe(" work data/transcribe/work/matter-run");
  });

  test("a failure from outside the engine has no known work", async () => {
    const { t, clock, calls } = await running(1);
    await press(t, key(t, "S"), () => calls[0]!.crash());
    const frame = await press(t, tab(t), tab(t), () =>
      clock.advance(MESSAGE_FADE_MS),
    );
    expect(tabsLine(frame)).toContain("─ Failed (1) ─");
    expect(detailLine(frame)).toBe(" work unknown");
  });

  test("a failed book is queued again with ⏎: • while queued, ✗ once unqueued", async () => {
    const { t, calls } = await running(1);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter-1"));
    let frame = await press(t, enter(t));
    expect(detailLine(frame)).toBe(" · Queued " + MATTER);
    expect(bookLines(frame)[0]).toStartWith("│  • Iain M. Banks");
    // the Queue view marks it ✗ instead of its number, as the prototype does
    frame = await press(t, tab(t));
    expect(bookLines(frame)).toEqual([
      "│▌ ✗ Iain M. Banks - Culture 08 - Matter  ◆ 2024-03-01  1.1G                   │",
    ]);
    frame = await press(
      t,
      () => t.mockInput.pressTab({ shift: true }),
      () => t.mockInput.pressArrow("up"),
    );
    expect(selectedLine(frame)).toStartWith("│▌ • Iain M. Banks");
    frame = await press(t, enter(t));
    expect(detailLine(frame)).toBe(" · Unqueued " + MATTER);
    expect(bookLines(frame)[0]).toStartWith("│  ✗ Iain M. Banks");
    expect(tabsLine(frame)).toContain("─ Queue (0) ─ Failed (1) ─");
  });

  test("a book failing again keeps one Failed row, with the latest work", async () => {
    const { t, clock, calls } = await running(1);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter-1"));
    await press(t, enter(t), key(t, "S"));
    let frame = await press(t, () => calls[1]!.fail("/work/matter-2"));
    expect(runBox(frame)[0]).toContain(" done 0 · failed 1 ");
    frame = await press(t, tab(t), tab(t), () =>
      clock.advance(MESSAGE_FADE_MS),
    );
    expect(tabsLine(frame)).toContain("─ Failed (1) ─");
    expect(bookLines(frame)).toHaveLength(1);
    expect(detailLine(frame)).toBe(" work /work/matter-2");
  });

  test("a failure, then a success: the failed book stays, the next one leaves", async () => {
    const { t, calls } = await running(2);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter"));
    let frame = await press(t, () => calls[1]!.succeed());
    expect(detailLine(frame)).toBe(WRITTEN_CLEANED);
    expect(runBox(frame)[0]).toContain(" done 1 · failed 1 ");
    expect(frame).toContain("vtt 285");
    expect(bookLines(frame).map((r) => r.slice(0, 20))).toEqual([
      "│▌ ✗ Iain M. Banks -",
      "│    Ursula K. Le Gu",
    ]);
    frame = await press(t, tab(t), tab(t));
    expect(bookLines(frame).map((r) => r.slice(0, 20))).toEqual([
      "│▌ ✗ Iain M. Banks -",
    ]);
  });
});

const WRITTEN_CLEANED = " · Transcript written · work and cached WAV removed";
/** The header's Clean line. */
const cleanLine = (frame: string) =>
  rows(frame).find((r) => r.startsWith("│ Clean "));
/** The colour of the Clean line's auto-clean state, the line's last word. */
const autoCleanColor = (t: Awaited<ReturnType<typeof testRender>>) => {
  const line = t.captureSpans().lines[2]!.spans;
  const word = line.findLast((sp) => /^(on|off)$/.test(sp.text.trim()))!;
  return [word.text.trim(), hexOf(word.fg)];
};

describe("cleaning", () => {
  const tab = (t: Awaited<ReturnType<typeof testRender>>) => () =>
    t.mockInput.pressTab();

  test("X asks with the counts and sizes measured now; Esc keeps everything", async () => {
    const { t, store } = await running(0, 100);
    store.usage = {
      cache: { count: 112, bytes: 68 * GiB },
      work: { count: 15, bytes: 512 * MiB },
    };
    let frame = await press(t, key(t, "X"));
    expect(detailLine(frame)).toBe(
      " ? Delete cache 112 files 68.0G and work 15 runs 512M?",
    );
    expect(legendLine(frame)).toBe(" ⏎ yes  Esc no");
    // the Clean line shows the numbers asked about
    expect(cleanLine(frame)).toContain(
      "cache 112 files 68.0G  ·  work 15 runs 512M",
    );
    frame = await press(t, escape(t));
    expect(store.cleans).toBe(0);
    expect(detailLine(frame)).toBe(" " + MATTER);
  });

  test("X then ⏎ cleans, then the Clean line is measured again", async () => {
    const { t, store } = await running(0, 100);
    await press(t, key(t, "X"));
    const frame = await press(t, enter(t));
    expect(store.cleans).toBe(1);
    expect(detailLine(frame)).toBe(" · Cache and work cleaned");
    expect(cleanLine(frame)).toContain("cache 0 files 0M  ·  work 0 runs 0M");
  });

  test("X is refused while a book is transcribed, and while stopping with one", async () => {
    const { t, store } = await running(1);
    await press(t, key(t, "S"));
    let frame = await press(t, key(t, "X"));
    expect(detailLine(frame)).toBe(" · Clean when the queue is idle");
    expect(legendLine(frame)).not.toContain("yes");
    frame = await press(t, key(t, "S"), key(t, "X"));
    expect(runBox(frame)[0]).toContain("■ STOPPING");
    expect(detailLine(frame)).toBe(" · Clean when the queue is idle");
    await press(t, enter(t));
    expect(store.cleans).toBe(0);
  });

  test("S does not start a book while cleaning", async () => {
    const { t, store, calls } = await running(1);
    store.holdClean = true;
    await press(t, key(t, "X"), enter(t));
    let frame = await press(t, key(t, "S"));
    expect(detailLine(frame)).toBe(" · Cleaning · start once it is done");
    expect(calls).toHaveLength(0);
    frame = await press(t, () => store.finishClean());
    expect(detailLine(frame)).toBe(" · Cache and work cleaned");
    await press(t, key(t, "S"));
    expect(calls).toHaveLength(1);
  });

  test("after X, a failed book's detail line reads work cleaned", async () => {
    const { t, clock, calls } = await running(1);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter-run"));
    await press(t, key(t, "X"), enter(t));
    const frame = await press(t, tab(t), tab(t), () =>
      clock.advance(MESSAGE_FADE_MS),
    );
    expect(tabsLine(frame)).toContain("─ Failed (1) ─");
    expect(detailLine(frame)).toBe(" work work cleaned");
  });

  test("T toggles auto-clean: on (green) by default, off (yellow)", async () => {
    const t = await open(100, 24);
    expect(autoCleanColor(t)).toEqual(["on", "#9ece6a"]);
    let frame = await press(t, key(t, "T"));
    expect(cleanLine(frame)).toContain("T auto-clean off");
    expect(autoCleanColor(t)).toEqual(["off", "#e0af68"]);
    frame = await press(t, key(t, "T"));
    expect(cleanLine(frame)).toContain("T auto-clean on");
  });

  test("auto-clean on: a successful run is cleaned, a failed one never", async () => {
    const { t, calls, store } = await running(2, 100);
    await press(t, key(t, "S"), () => calls[0]!.fail("/work/matter"));
    expect(store.cleanedRuns).toEqual([]);
    store.usage = {
      cache: { count: 3, bytes: 3 * GiB },
      work: { count: 1, bytes: 1 * MiB },
    };
    const frame = await press(t, () => calls[1]!.succeed());
    expect(store.cleanedRuns).toEqual([
      {
        workDir: `/work/${REVELATION}`,
        outputPath: `/output/${REVELATION}.vtt`,
        wavCachePaths: [`/cache/${REVELATION}.wav`],
        transcript: SESSION_TRANSCRIPT,
      },
    ]);
    expect(detailLine(frame)).toBe(WRITTEN_CLEANED);
    expect(cleanLine(frame)).toContain("cache 3 files 3.0G  ·  work 1 runs 1M");
  });

  test("auto-clean off: nothing is cleaned; the Clean line is measured after each book", async () => {
    const { t, calls, store } = await running(2, 100);
    await press(t, key(t, "T"), key(t, "S"));
    store.usage = {
      cache: { count: 111, bytes: 68 * GiB },
      work: { count: 15, bytes: 13 * GiB },
    };
    let frame = await press(t, () => calls[0]!.succeed());
    expect(detailLine(frame)).toBe(" · Transcript written");
    expect(cleanLine(frame)).toContain(
      "cache 111 files 68.0G  ·  work 15 runs 13.0G",
    );
    store.usage = {
      cache: { count: 112, bytes: 69 * GiB },
      work: { count: 16, bytes: 14 * GiB },
    };
    frame = await press(t, () => calls[1]!.fail("/work/revelation"));
    expect(cleanLine(frame)).toContain(
      "cache 112 files 69.0G  ·  work 16 runs 14.0G",
    );
    expect(store.cleanedRuns).toEqual([]);
  });
});

describe("keys arriving faster than renders", () => {
  test("two ⏎ before a render queue two books", async () => {
    const t = await open();
    const frame = await press(t, () => {
      t.mockInput.pressEnter();
      t.mockInput.pressEnter();
    });
    expect(tabsLine(frame)).toContain("─ Queue (2) ─");
    expect(selectedLine(frame)).toContain("Le Guin");
  });

  test("⏎ then S before a render starts the queued book", async () => {
    const tx = fakeTranscription();
    const t = await open(80, 24, fakeDeps(BOOKS, undefined, fakeClock(), tx));
    await press(t, () => {
      t.mockInput.pressEnter();
      t.mockInput.pressKey("S");
    });
    expect(tx.calls.map((c) => c.book.name)).toEqual([MATTER]);
  });
});

describe("pasted text", () => {
  test("is never taken as keys", async () => {
    const tx = fakeTranscription();
    const t = await open(80, 24, fakeDeps(BOOKS, undefined, fakeClock(), tx));
    const frame = await press(t, enter(t), () =>
      t.mockInput.pasteBracketedText("S\rqA/e"),
    );
    expect(t.renderer.isDestroyed).toBe(false);
    expect(tx.calls).toHaveLength(0);
    expect(tabsLine(frame)).toContain("─ Queue (1) ─");
    expect(filterLine(frame)).toContain("│ / search   ebook required");
  });

  test("goes into the search while typing one", async () => {
    const t = await open();
    const frame = await press(t, key(t, "/"), () =>
      t.mockInput.pasteBracketedText("culture\nq"),
    );
    expect(t.renderer.isDestroyed).toBe(false);
    expect(filterLine(frame)).toContain("│ / culture q▌");
  });
});

test("Queue numbers past 99 keep all their digits", async () => {
  const many = Array.from({ length: 120 }, (_, i) =>
    book(`Author - Book ${String(i + 1).padStart(3, "0")}`, "2024-01-01", MiB),
  );
  const t = await open(80, 24, fakeDeps(many));
  await press(t, key(t, "o"), key(t, "o")); // a-z: Book 001 first
  await press(t, key(t, "A"), enter(t), () => t.mockInput.pressTab());
  let frame = t.captureCharFrame();
  for (let i = 0; i < 10; i++)
    frame = await press(t, () => t.mockInput.pressKey("\x1b[6~"));
  expect(selectedLine(frame)).toStartWith("│▌101 Author - Book 101");
});

describe("small panes", () => {
  test("tabs that do not fit shrink the others to a short name and count", async () => {
    const t = await open(80, 24);
    // the views box's top edge, under the 4-row header
    const tabs = (frame: string) => rows(frame)[4]!;
    let frame = t.captureCharFrame();
    expect(tabs(frame)).toContain(
      "─ Untranscribed (3) ─ Queue (0) ─ Failed (0) ─ Transcribed (",
    );
    frame = await press(t, () => t.resize(60, 24));
    expect(tabs(frame)).toMatch(
      /^╭─ Untranscribed \(3\) ─ Q 0 ─ F 0 ─ Trn \d+ ─+╮$/,
    );
    frame = await press(t, () => t.mockInput.pressTab({ shift: true }));
    expect(tabs(frame)).toMatch(
      /^╭─ Untrn 3 ─ Q 0 ─ F 0 ─ Transcribed \(\d+\) ─+╮$/,
    );
    frame = await press(t, () => t.resize(MIN_PANE.width, 24));
    expect(tabs(frame)).toMatch(/─╮$/);
  });

  test("tabs that still do not fit are all short, the selected one included", async () => {
    const many = Array.from({ length: 331 }, (_, i) =>
      book(`Author - Book ${i}`, "2024-01-01", MiB),
    );
    const t = await open(MIN_PANE.width, 24, fakeDeps(many));
    expect(t.captureCharFrame().split("\n")[4]).toBe(
      "╭─ Untrn 331 ─ Q 0 ─ F 0 ─ Trn 3 ──────╮",
    );
  });

  const booksLine = (frame: string) =>
    rows(frame).find((r) => r.startsWith("│ Books "));

  test("columns drop as the pane narrows: duration, then size, then date", async () => {
    // The list is the pane less its borders and the selection bar.
    const { duration, size, date } = COLUMN_MIN_WIDTH;
    const t = await open(
      duration + 3,
      24,
      fakeDeps(BOOKS, async () => 61_320),
    );
    let frame = await press(t, key(t, "d"));
    expect(filterLine(frame)).toContain("duration on");
    const tail = async (width: number) =>
      firstBook(await press(t, () => t.resize(width, 24)))!.replace(
        /^.*Matter +/,
        "",
      );
    expect(await tail(duration + 3)).toBe("◆ 2024-03-01  1.1G  17h02m │");
    expect(await tail(duration + 2)).toBe("◆ 2024-03-01  1.1G │");
    expect(await tail(size + 3)).toBe("◆ 2024-03-01  1.1G │");
    expect(await tail(size + 2)).toBe("◆ 2024-03-01 │");
    expect(await tail(date + 3)).toBe("◆ 2024-03-01 │");
    expect(await tail(date + 2)).toBe("◆ │");
    frame = await press(t, () => t.resize(MIN_PANE.width, 24));
    expect(firstBook(frame)).toBe("│▌   Iain M. Banks - …re 08 - Matter ◆ │");
  });

  test("the header lines take their short forms when they do not fit", async () => {
    const t = await open(85, 24);
    let frame = t.captureCharFrame();
    expect(cleanLine(frame)).toBe(
      "│ Clean cache 110 files 67.5G  ·  work 14 runs 12.5G   X clean now   T auto-clean on│",
    );
    frame = await press(t, () => t.resize(84, 24));
    expect(cleanLine(frame)).toBe(
      `│ Clean 67.5G · 12.5G  X clean  T auto on${" ".repeat(42)}│`,
    );
    frame = await press(t, () => t.resize(59, 24));
    expect(booksLine(frame)).toBe(
      "│ Books m4b 1,001  ·  epub 592  ·  vtt 284  ·  epub&!vtt 3│",
    );
    frame = await press(t, () => t.resize(58, 24));
    expect(booksLine(frame)).toBe(
      `│ Books m4b 1,001  ·  epub 592${" ".repeat(27)}│`,
    );
  });

  test("the legend drops its lowest-priority keys first, the last of a priority first", async () => {
    const t = await open(100, 24);
    const seen: string[] = [];
    for (let width = 100; width >= MIN_PANE.width; width--) {
      const legend = legendLine(await press(t, () => t.resize(width, 24)))!;
      expect(legend.length).toBeLessThanOrEqual(width);
      if (seen.at(-1) !== legend) seen.push(legend);
    }
    expect(seen).toEqual([
      " ⏎ queue/unqueue  A add all  / search  e ebook  o sort  d duration  S start  Tab view  q quit",
      " ⏎ queue/unqueue  A add all  / search  e ebook  o sort  S start  Tab view  q quit",
      " ⏎ queue/unqueue  A add all  / search  e ebook  o sort  S start  Tab view",
      " ⏎ queue/unqueue  A add all  / search  e ebook  S start  Tab view",
      " ⏎ queue/unqueue  A add all  / search  S start  Tab view",
      " ⏎ queue/unqueue  A add all  / search  S start",
      " ⏎ queue/unqueue  A add all  S start",
    ]);
  });

  test(`the run box shrinks to one line below ${RUN_BOX_TWO_LINES_MIN_HEIGHT} rows, with a book running`, async () => {
    const { t, clock, calls } = await running(
      1,
      80,
      RUN_BOX_TWO_LINES_MIN_HEIGHT,
    );
    await press(t, key(t, "S"));
    let frame = await press(t, () => {
      clock.advance(40_000);
      calls[0]!.progress({ step: "to-wav", percent: 40 });
    });
    expect(runBox(frame).slice(1)).toEqual([
      "│ Iain M. Banks - Culture 08 - Matter                    converting to WAV 1/1 │",
      `│ ${"━".repeat(21)}${"─".repeat(31)}  40%  40s · ~1m00s left │`,
    ]);
    frame = await press(t, () =>
      t.resize(80, RUN_BOX_TWO_LINES_MIN_HEIGHT - 1),
    );
    expect(runBox(frame).slice(1)).toEqual([
      `│ ${MATTER.padEnd(36)} ${"━".repeat(6)}${"─".repeat(9)}  40%  40s · ~1m00s left │`,
      `╰${"─".repeat(78)}╯`,
    ]);
    expect(legendLine(frame)).toStartWith(" ⏎ queue/unqueue");
  });

  test(`the smallest pane, ${MIN_PANE.width}×${MIN_PANE.height}, still has the run box and the legend`, async () => {
    const { t, calls } = await running(1, MIN_PANE.width, MIN_PANE.height);
    const frame = await press(t, key(t, "S"), () =>
      calls[0]!.progress({ step: "transcribe", percent: 40 }),
    );
    const r = rows(frame);
    expect(r).toHaveLength(13);
    expect(r[8]).toStartWith("╭─  ▶ RUNNING  ─");
    expect(r[9]).toBe("│ …Banks … ━━━────  40%  0s · ~0s left │");
    expect(r[11]).toBe(" ⏎ queue/unqueue  A add all  S stop");
  });

  test(`below ${MIN_PANE.width} columns or ${MIN_PANE.height} rows: enlarge pane and the progress line`, async () => {
    const t = await open(MIN_PANE.width - 1, 24);
    expect(rows(t.captureCharFrame()).filter(Boolean)).toEqual([
      " enlarge pane",
      " ■ STOPPED  queue empty · add books",
    ]);
    let frame = await press(t, () => t.resize(80, MIN_PANE.height - 1));
    expect(rows(frame).filter(Boolean)).toEqual([
      " enlarge pane",
      " ■ STOPPED  queue empty · add books with ⏎ or A",
    ]);
    frame = await press(t, () => t.resize(MIN_PANE.width, MIN_PANE.height));
    // the screen is back, its tabs all short at this width
    expect(rows(frame)[4]).toContain("─ Untrn 3 ─");
  });

  test("the progress line keeps the book being transcribed, and keys still work", async () => {
    const { t, clock, calls } = await running(2, 100, MIN_PANE.height - 1);
    let frame = await press(t, key(t, "S"));
    expect(rows(frame)[1]).toBe(
      ` ▶ RUNNING  ${MATTER.padEnd(48)} to-wav 1/1 ${"─".repeat(18)}   0% 0s`,
    );
    frame = await press(t, () => {
      clock.advance(40_000);
      calls[0]!.progress({ step: "to-wav", percent: 40 });
    });
    expect(rows(frame)[1]).toBe(
      ` ▶ RUNNING  ${MATTER.padEnd(40)} to-wav 1/1 ${"━".repeat(7)}${"─".repeat(11)}  40% 40s ~1m00s`,
    );
    frame = await press(t, key(t, "S"));
    expect(rows(frame)[1]).toStartWith(" ■ STOPPING  Iain M. Banks");
    frame = await press(t, key(t, "S"));
    expect(calls[0]!.signal.aborted).toBe(true);
    expect(rows(frame)[1]).toBe(" ■ STOPPED  2 waiting · S to start");
  });

  test("a too-small pane drops a confirmation it hides; ⏎ never answers it", async () => {
    const { t, store } = await running(0);
    let frame = await press(t, key(t, "X"));
    expect(detailLine(frame)).toStartWith(" ? Delete cache");
    await press(t, () => t.resize(MIN_PANE.width - 1, MIN_PANE.height - 1));
    await press(t, enter(t));
    frame = await press(t, () => t.resize(80, 24));
    expect(store.cleans).toBe(0);
    expect(detailLine(frame)).not.toStartWith(" ? ");
  });

  test("the tiny progress line keeps the percent and times when narrow", async () => {
    const { t, clock, calls } = await running(1, MIN_PANE.width - 1, 11);
    await press(t, key(t, "S"));
    const frame = await press(t, () => {
      clock.advance(40_000);
      calls[0]!.progress({ step: "to-wav", percent: 40 });
    });
    const line = rows(frame)[1]!;
    expect(line.length).toBeLessThanOrEqual(MIN_PANE.width - 1);
    expect(line).toStartWith(" ▶ RUNNING ");
    expect(line).toEndWith(" 40% 40s ~1m00s");
  });
});

describe("the Transcribed view", () => {
  const toTranscribed = (t: Awaited<ReturnType<typeof testRender>>) => () =>
    t.mockInput.pressTab({ shift: true });
  const toUntranscribed = (t: Awaited<ReturnType<typeof testRender>>) => () =>
    t.mockInput.pressTab();

  test("newest transcript first, ebook required: ◆, date, duration, time, rate; the shown books' rate; the detail line", async () => {
    const t = await open();
    const frame = await press(t, toTranscribed(t));
    expect(tabsLine(frame)).toContain("─ Transcribed (3) ─");
    expect(filterLine(frame)).toBe(
      `│ / search   ebook required   rate 70×${" ".repeat(41)}│`,
    );
    expect(bookLines(frame)).toEqual([
      "│▌   Terence Tao - Six Math Essentials     ◆ 2026-12-03   1h43m    1m31s   67× │",
      "│    …Bailey - The Sound of a Wild Snail … ◆ 2026-12-03   3h10m    2m38s   72× │",
      // provenance unreadable: unknown values, dated by the file in the library
      "│    …M. Banks - …re 01 - Consider Phlebas ◆ ?                ?        ?     ? │",
    ]);
    expect(detailLine(frame)).toBe(` ${TAO} · 2026-12-03T02:07Z`);
    const end = await press(
      t,
      () => t.mockInput.pressArrow("down"),
      () => t.mockInput.pressArrow("down"),
    );
    expect(detailLine(end)).toBe(` ${PHLEBAS} · ?`);
    expect(legendLine(end)).toBe(
      " / search  e ebook  S start  Tab view  q quit",
    );
  });

  test("its search and ebook filter are its own; the count and the rate follow them", async () => {
    const t = await open();
    let frame = await press(
      t,
      toTranscribed(t),
      key(t, "/"),
      () => t.mockInput.typeText("culture"),
      enter(t),
    );
    expect(filterLine(frame)).toContain(
      "│ / culture   ebook required   rate ?",
    );
    expect(bookLines(frame)).toHaveLength(1);
    expect(firstBook(frame)).toContain("Consider Phlebas");
    expect(tabsLine(frame)).toContain(
      "╭─ Untranscribed (3) ─ Queue (0) ─ Failed (0) ─ Transcribed (1) ─",
    );

    // Untranscribed keeps its own: no search, ebook required
    frame = await press(t, toUntranscribed(t));
    expect(filterLine(frame)).toContain(
      "│ / search   ebook required   sort newest",
    );
    expect(bookLines(frame)).toHaveLength(3);
    frame = await press(t, key(t, "e"));
    expect(tabsLine(frame)).toContain("Untranscribed (4)");
    expect(tabsLine(frame)).toContain("Transcribed (1)");

    // back in Transcribed: its search kept, its filter still required
    frame = await press(t, toTranscribed(t), escape(t));
    expect(filterLine(frame)).toContain(
      "│ / search   ebook required   rate 70×",
    );
    frame = await press(t, key(t, "e"));
    expect(filterLine(frame)).toContain("│ / search   ebook any   rate 68×");
    expect(tabsLine(frame)).toContain("Transcribed (4)");

    // a paste goes into the search being typed, Transcribed's
    frame = await press(t, key(t, "/"), () =>
      t.mockInput.pasteBracketedText("tao"),
    );
    expect(filterLine(frame)).toContain("│ / tao▌   ebook any   rate 67×");
    frame = await press(t, enter(t), toUntranscribed(t));
    expect(filterLine(frame)).toContain("│ / search   ebook any   sort newest");
  });

  test("⏎ A o d Del do nothing", async () => {
    const tx = fakeTranscription();
    const t = await open(80, 24, fakeDeps(BOOKS, undefined, fakeClock(), tx));
    const before = await press(t, toTranscribed(t));
    for (const k of [
      enter(t),
      key(t, "A"),
      key(t, "o"),
      key(t, "d"),
      () => t.mockInput.pressKey("\x1b[3~"),
      () => t.mockInput.pressBackspace(),
    ])
      expect(await press(t, k)).toBe(before);
    expect(await press(t, key(t, "S"))).toContain("Queue is empty");
    expect(tx.calls).toHaveLength(0);
  });

  const tail = (line: string) => line.replace(/^.*Essentials +/, "");
  test.each([
    [
      TRANSCRIBED_COLUMN_MIN_WIDTH.time,
      "◆ 2026-12-03   1h43m    1m31s   67× │",
    ],
    [TRANSCRIBED_COLUMN_MIN_WIDTH.time - 1, "◆ 2026-12-03   1h43m   67× │"],
    [TRANSCRIBED_COLUMN_MIN_WIDTH.duration - 1, "◆ 2026-12-03   67× │"],
    [TRANSCRIBED_COLUMN_MIN_WIDTH.date - 1, "◆   67× │"],
    [TRANSCRIBED_COLUMN_MIN_WIDTH.rate - 1, "◆ │"],
  ])(
    "a list %p wide: columns drop time, duration, date, then the rate",
    async (listWidth, expected) => {
      // The list is the pane less its borders and the selection bar.
      const t = await open(listWidth + 3, 24);
      const frame = await press(t, toTranscribed(t));
      expect(tail(firstBook(frame)!)).toBe(expected);
    },
  );

  test("a book transcribed in this session goes to the top at once, with its run's values", async () => {
    const { t, calls } = await running(1);
    let frame = await press(t, key(t, "S"), toTranscribed(t));
    expect(tabsLine(frame)).toContain("Transcribed (3)");
    frame = await press(t, () => calls[0]!.succeed());
    expect(tabsLine(frame)).toContain("─ Transcribed (4) ─");
    expect(tabsLine(frame)).toContain("Untranscribed (2)");
    expect(bookLines(frame)[0]).toBe(
      "│▌   Iain M. Banks - Culture 08 - Matter   ◆ 2026-12-03  17h02m   14m00s   73× │",
    );
    expect(bookLines(frame)[1]).toContain(TAO);
    // the shown books' rate counts it
    expect(filterLine(frame)).toContain("rate 72×");
  });

  test("a run whose transcript has unknown values still goes to the top, with ?", async () => {
    const { t, calls } = await running(1);
    await press(t, key(t, "S"));
    const frame = await press(
      t,
      () =>
        calls[0]!.succeed({
          generatedMs: Date.parse("2026-12-03T12:00:00Z"),
          audioSec: null,
          elapsedSec: null,
        }),
      toTranscribed(t),
    );
    expect(bookLines(frame)[0]).toBe(
      "│▌   Iain M. Banks - Culture 08 - Matter   ◆ 2026-12-03       ?        ?     ? │",
    );
  });
});
