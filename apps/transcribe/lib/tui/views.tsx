/** @jsxImportSource @opentui/react */
/**
 * The views box's contents: the tabs in its top edge, the filter line, the
 * book rows with the responsive column rules, and what the detail line says
 * of a Failed or Transcribed row.
 */

import { isAbsolute, relative } from "node:path";

import { config } from "../config.ts";
import { C, Line, type Seg, s, segLen } from "./draw.tsx";
import type { Durations } from "./durations.ts";
import type { Filter, Sort } from "./find.ts";
import {
  alignRight,
  fit,
  formatHm,
  formatHms,
  formatIsoDate,
  formatIsoMinute,
  formatSize,
  shortenName,
} from "./format.ts";
import type { Book, TranscribedBook } from "./library.ts";
import type { Failure, Mark } from "./queue.ts";
import { bookRate, formatRate } from "./rate.ts";

export type ViewId = "untranscribed" | "queue" | "failed" | "transcribed";

/** The views with a filter line: each keeps its own search and ebook
 * filter. */
export type FindView = Extract<ViewId, "untranscribed" | "transcribed">;

export const FIND_VIEWS: readonly FindView[] = ["untranscribed", "transcribed"];

export const isFindView = (v: ViewId): v is FindView =>
  (FIND_VIEWS as readonly ViewId[]).includes(v);

/** The views, in tab order. `short` names a tab that is not selected when
 * the tabs do not fit. */
export const VIEWS: Array<{
  id: ViewId;
  name: string;
  short: string;
  empty: string;
}> = [
  {
    id: "untranscribed",
    name: "Untranscribed",
    short: "Untrn",
    empty: "No books match",
  },
  {
    id: "queue",
    name: "Queue",
    short: "Q",
    empty: "Queue is empty · add books from Untranscribed",
  },
  { id: "failed", name: "Failed", short: "F", empty: "No failures" },
  {
    id: "transcribed",
    name: "Transcribed",
    short: "Trn",
    empty: "No books match",
  },
];

/** List widths (the pane less 3 columns) from which each row column shows,
 * in Untranscribed and Queue. */
export const COLUMN_MIN_WIDTH = { duration: 70, size: 62, date: 52 };

/** The same in Transcribed: the time drops first, the rate last. */
export const TRANSCRIBED_COLUMN_MIN_WIDTH = {
  time: 77,
  duration: 68,
  date: 60,
  rate: 44,
};

/** A row column after the name and `◆`: its cell, `width` wide, shown from
 * a list `minWidth` wide. */
export interface Column<B extends Book> {
  minWidth: number;
  width: number;
  cell: (b: B) => Seg;
}

const dateCell = (ms: number | null) =>
  s(" " + (ms === null ? "?".padEnd(10) : formatIsoDate(ms)), C.dim);

/** Untranscribed and Queue columns: date, size, and the duration when
 * durations are given. */
export function bookColumns(durations: Durations | null): Column<Book>[] {
  const { date, size, duration } = COLUMN_MIN_WIDTH;
  return [
    { minWidth: date, width: 11, cell: (b) => dateCell(b.mtimeMs) },
    {
      minWidth: size,
      width: 6,
      cell: (b) => s(alignRight(formatSize(b.sizeBytes), 6), C.dim),
    },
    ...(durations
      ? [
          {
            minWidth: duration,
            width: 8,
            cell: (b: Book) => durationCell(durations.get(b.path)),
          },
        ]
      : []),
  ];
}

/** Transcribed columns: date transcribed, audio duration, transcription
 * time and rate, `?` where the transcript's provenance does not say. */
export const TRANSCRIBED_COLUMNS: readonly Column<TranscribedBook>[] = (() => {
  const { date, duration, time, rate } = TRANSCRIBED_COLUMN_MIN_WIDTH;
  const known = (x: number | null, f: (x: number) => string) =>
    x === null ? "?" : f(x);
  return [
    {
      minWidth: date,
      width: 11,
      cell: (b) => dateCell(b.transcript.generatedMs),
    },
    {
      minWidth: duration,
      width: 8,
      cell: (b) =>
        s(alignRight(known(b.transcript.audioSec, formatHm), 8), C.dim),
    },
    {
      minWidth: time,
      width: 9,
      cell: (b) =>
        s(alignRight(known(b.transcript.elapsedSec, formatHms), 9), C.dim),
    },
    {
      minWidth: rate,
      width: 6,
      cell: (b) => s(alignRight(formatRate(bookRate(b.transcript)), 6)),
    },
  ];
})();

/** Tabs as the views box's title: the selected one bold on a raised
 * background, each with its count. When they do not fit the box, the others
 * shrink to a short name and count (`Untrn 331 ─ Q 0 ─ F 0 ─ Transcribed (261)`),
 * then the selected one too. */
export function tabTitle(
  view: ViewId,
  countOf: (v: ViewId) => number,
  boxWidth: number,
): Seg[] {
  /** 0: every name in full; 1: the others short; 2: all short. */
  const title = (level: 0 | 1 | 2) =>
    VIEWS.flatMap((v, i) => {
      const on = v.id === view;
      const n = countOf(v.id);
      const short = level === 2 || (level === 1 && !on);
      return [
        ...(i ? [s("─", C.faint)] : []),
        s(
          short ? ` ${v.short} ${n} ` : ` ${v.name} (${n}) `,
          on ? C.text : C.dim,
          on,
          on ? C.raised : undefined,
        ),
      ];
    });
  // A box's top edge holds its title between "╭─" and at least "──╮".
  const fits = (segs: Seg[]) => segLen(segs) <= boxWidth - 5;
  return [title(0), title(1)].find(fits) ?? title(2);
}

/** A filter line: search (with a cursor while typing), ebook filter, then
 * the view's own settings. */
export function filterSegs({
  filter,
  typing,
  settings,
}: {
  filter: Filter;
  typing: boolean;
  settings: Seg[];
}): Seg[] {
  const { search } = filter;
  return [
    s(" / ", C.key, true),
    typing
      ? s(search + "▌", C.text, true)
      : s(search || "search", search ? C.text : C.dim),
    s("   ebook ", C.dim),
    s(filter.ebookRequired ? "required" : "any", C.text),
    ...settings,
  ];
}

/** Untranscribed's filter line settings: sort, and the duration column's
 * probing progress when shown. */
export function sortSegs({
  sort,
  duration,
}: {
  sort: Sort;
  duration: { shown: boolean; pending: number; total: number };
}): Seg[] {
  return [
    s("   sort ", C.dim),
    s(sort, C.text),
    ...(duration.shown
      ? [
          s("   duration ", C.dim),
          duration.pending
            ? s(
                `probing ${duration.total - duration.pending}/${duration.total}`,
                C.yellow,
              )
            : s("on", C.text),
        ]
      : []),
  ];
}

/** A duration cell: `…` while probing, `?` when the probe failed. */
function durationCell(sec: number | null | undefined): Seg {
  return s(
    alignRight(sec === undefined ? "…" : sec === null ? "?" : formatHm(sec), 8),
    sec === undefined ? C.faint : C.text,
  );
}

const FAILED_MARK = s(" ✗ ", C.red, true);

/** A row's mark, as the prototype chains them: `▶` on the book being
 * transcribed, `•` on a queued book (not in the Queue view, where every book
 * is queued), `✗` on a book that failed this session, else the Queue view's
 * number. */
function markSeg(view: ViewId, marks: Mark[], i: number, w: number): Seg {
  const seg = (() => {
    if (marks.includes("active")) return s(" ▶ ", C.green, true);
    if (marks.includes("queued") && view !== "queue")
      return s(" • ", C.accent, true);
    if (marks.includes("failed")) return FAILED_MARK;
    if (view === "queue")
      return s(alignRight(String(i + 1), w - 1) + " ", C.dim);
    return s("   ");
  })();
  return { ...seg, t: seg.t.padStart(w) };
}

/** The mark column's width: 3, or wider for Queue numbers past 99. */
const markWidth = (view: ViewId, n: number) =>
  view === "queue" ? Math.max(3, String(n).length + 1) : 3;

/** The first visible row of a list `n` long and `h` high, keeping the
 * selection a third of the way down. */
const firstRow = (cur: number, n: number, h: number) =>
  Math.max(0, Math.min(cur - Math.floor(h / 3), n - h));

/** Transcribed's filter line setting: the rate of the shown books. */
export const rateSegs = (rate: number | null): Seg[] => [
  s("   rate ", C.dim),
  s(formatRate(rate), C.text),
];

/** The visible rows of a book list, `h` high and `w` wide, scrolled to keep
 * the selection a third of the way down. The columns show from their list
 * widths. */
export function bookRows<B extends Book>({
  view,
  list,
  cur,
  w,
  h,
  columns,
  marksOf,
}: {
  view: ViewId;
  list: readonly B[];
  cur: number;
  w: number;
  h: number;
  columns: readonly Column<B>[];
  marksOf: (path: string) => Mark[];
}) {
  const start = firstRow(cur, list.length, h);
  const cols = columns.filter((c) => w >= c.minWidth);
  const markW = markWidth(view, list.length);
  const fixed = 3 + markW + cols.reduce((n, c) => n + c.width, 0);
  // Keep the columns next to the names instead of at the far edge.
  const longest = Math.max(20, ...list.map((b) => b.name.length));
  const nameW = Math.max(8, Math.min(w - fixed, longest + 1));
  return list.slice(start, start + h).map((b, j) => {
    const i = start + j;
    const on = i === cur;
    return (
      <Line
        key={b.path}
        bg={on ? C.sel : undefined}
        width={w}
        segs={[
          s(on ? "▌" : " ", C.accent),
          markSeg(view, marksOf(b.path), i, markW),
          s(fit(shortenName(b.name, nameW), nameW), C.text, on),
          s(b.hasEbook ? " ◆" : "  ", C.accent),
          ...cols.map((c) => c.cell(b)),
        ]}
      />
    );
  });
}

/** The visible rows of the Failed view: `✗` and the name, shortened to the
 * width. */
export function failedRows({
  list,
  cur,
  w,
  h,
}: {
  list: readonly Failure[];
  cur: number;
  w: number;
  h: number;
}) {
  const start = firstRow(cur, list.length, h);
  return list.slice(start, start + h).map((f, j) => {
    const on = start + j === cur;
    return (
      <Line
        key={f.book.path}
        bg={on ? C.sel : undefined}
        width={w}
        segs={[
          s(on ? "▌" : " ", C.accent),
          FAILED_MARK,
          s(fit(shortenName(f.book.name, w - 5), w - 5), C.text, on),
        ]}
      />
    );
  });
}

/** The detail line for a failed book: where its transcription work was kept,
 * for its logs, or that cleaning deleted it. */
export function failedDetail(f: Failure): Seg[] {
  const where =
    f.workDir === null ? "work cleaned" : shownPath(f.workDir) || "unknown";
  return [s(" work ", C.dim), s(where, C.dim)];
}

/** The detail line for a transcribed book: its full name and the time its
 * transcript was made. */
export const transcribedDetail = (b: TranscribedBook): Seg[] => [
  s(" ", C.dim),
  s(b.name, C.dim),
  s(" · ", C.dim),
  s(
    b.transcript.generatedMs === null
      ? "?"
      : formatIsoMinute(b.transcript.generatedMs),
    C.dim,
  ),
];

/** A path inside the repository relative to its root, as the prototype shows
 * work folders (`data/transcribe/work/…`); any other path as is. */
function shownPath(path: string): string {
  const rel = relative(config.repoRoot, path);
  return path && !rel.startsWith("..") && !isAbsolute(rel) ? rel : path;
}
