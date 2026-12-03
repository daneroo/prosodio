/** @jsxImportSource @opentui/react */
/**
 * The views box's contents: the tabs in its top edge, the filter line and the
 * book rows, with the responsive column rules.
 */
import { C, Line, type Seg, s } from "./draw.tsx";
import type { Durations } from "./durations.ts";
import type { Find } from "./find.ts";
import {
  alignRight,
  fit,
  formatHm,
  formatIsoDate,
  formatSize,
  shortenName,
} from "./format.ts";
import type { Book } from "./library.ts";
import type { Mark } from "./queue.ts";

export type ViewId = "untranscribed" | "queue" | "failed";

export const VIEWS: Array<{ id: ViewId; name: string; empty: string }> = [
  { id: "untranscribed", name: "Untranscribed", empty: "No books match" },
  {
    id: "queue",
    name: "Queue",
    empty: "Queue is empty · add books from Untranscribed",
  },
  { id: "failed", name: "Failed", empty: "No failures" },
];

/** List widths (the pane less 3 columns) from which each row column shows. */
export const COLUMN_MIN_WIDTH = { duration: 70, size: 62, date: 52 };

/** Tabs as the views box's title: the selected one bold on a raised
 * background, each with its count. */
export function tabTitle(view: ViewId, countOf: (v: ViewId) => number): Seg[] {
  return VIEWS.flatMap((v, i) => {
    const on = v.id === view;
    return [
      ...(i ? [s("─", C.faint)] : []),
      s(
        ` ${v.name} (${countOf(v.id)}) `,
        on ? C.text : C.dim,
        on,
        on ? C.raised : undefined,
      ),
    ];
  });
}

/** The Untranscribed filter line: search (with a cursor while typing), ebook
 * filter, sort, and the duration column's probing progress when shown. */
export function filterSegs({
  find,
  typing,
  duration,
}: {
  find: Find;
  typing: boolean;
  duration: { shown: boolean; pending: number; total: number };
}): Seg[] {
  const { search } = find;
  return [
    s(" / ", C.key, true),
    typing
      ? s(search + "▌", C.text, true)
      : s(search || "search", search ? C.text : C.dim),
    s("   ebook ", C.dim),
    s(find.ebookRequired ? "required" : "any", C.text),
    s("   sort ", C.dim),
    s(find.sort, C.text),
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

/** A row's mark: `▶` on the book being transcribed, `•` on a queued book,
 * except in the Queue view, which numbers its rows instead. */
function markSeg(view: ViewId, mark: Mark | null, i: number): Seg {
  if (mark === "active") return s(" ▶ ", C.green, true);
  if (mark === "queued" && view !== "queue") return s(" • ", C.accent, true);
  if (view === "queue") return s(alignRight(String(i + 1), 2) + " ", C.dim);
  return s("   ");
}

/** The visible rows of a book list, `h` high and `w` wide, scrolled to keep
 * the selection a third of the way down. Durations show when given and the
 * list is wide enough. */
export function bookRows({
  view,
  list,
  cur,
  w,
  h,
  durations,
  markOf,
}: {
  view: ViewId;
  list: readonly Book[];
  cur: number;
  w: number;
  h: number;
  durations: Durations | null;
  markOf: (path: string) => Mark | null;
}) {
  const start = Math.max(0, Math.min(cur - Math.floor(h / 3), list.length - h));
  const cols = {
    duration: durations !== null && w >= COLUMN_MIN_WIDTH.duration,
    size: w >= COLUMN_MIN_WIDTH.size,
    date: w >= COLUMN_MIN_WIDTH.date,
  };
  const fixed =
    6 + (cols.date ? 11 : 0) + (cols.size ? 6 : 0) + (cols.duration ? 8 : 0);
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
          markSeg(view, markOf(b.path), i),
          s(fit(shortenName(b.name, nameW), nameW), C.text, on),
          s(b.hasEbook ? " ◆" : "  ", C.accent),
          ...(cols.date ? [s(" " + formatIsoDate(b.mtimeMs), C.dim)] : []),
          ...(cols.size
            ? [s(alignRight(formatSize(b.sizeBytes), 6), C.dim)]
            : []),
          ...(cols.duration ? [durationCell(durations!.get(b.path))] : []),
        ]}
      />
    );
  });
}
