/** @jsxImportSource @opentui/react */
/**
 * The transcribe TUI's screen (layout A of the prototype, spec #86): a header
 * box, the views box with its tabs in the top edge, the detail line, the run
 * box and the legend. Its outside world comes in as one dependency object.
 */
import {
  useKeyboard,
  useRenderer,
  useTerminalDimensions,
} from "@opentui/react";
import { useMemo, useState } from "react";
import type { TranscribeTuiDeps } from "./deps.ts";
import { C, LOGO_RUST, Line, Panel, type Seg, s, segLen } from "./draw.tsx";
import {
  alignRight,
  fit,
  formatCount,
  formatIsoDate,
  formatSize,
  shortenName,
} from "./format.ts";
import type { Book, LibraryTotals, Storage } from "./library.ts";

type ViewId = "untranscribed" | "queue" | "failed";

const VIEWS: Array<{ id: ViewId; name: string; empty: string }> = [
  { id: "untranscribed", name: "Untranscribed", empty: "No books match" },
  {
    id: "queue",
    name: "Queue",
    empty: "Queue is empty · add books from Untranscribed",
  },
  { id: "failed", name: "Failed", empty: "No failures" },
];

/** Rows `PgUp` / `PgDn` move. */
const PAGE = 10;

/** List widths (the pane less 3 columns) from which each row column shows. */
const COLUMN_MIN_WIDTH = { size: 62, date: 52 };

/** Height from which the run box has two lines instead of one. */
const RUN_BOX_TWO_LINES_MIN_HEIGHT = 18;

/** A legend entry: key, label, and drop priority (highest drops first). */
type LegendItem = [key: string, label: string, priority: number];

export function Screen({ deps }: { deps: TranscribeTuiDeps }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [{ books, totals }] = useState(() => deps.library.load());
  const [storage] = useState(() => deps.library.storage());
  const [view, setView] = useState<ViewId>("untranscribed");
  const [sel, setSel] = useState<Record<ViewId, number>>({
    untranscribed: 0,
    queue: 0,
    failed: 0,
  });

  // Untranscribed, ebook required, newest first. Search, filter and sort keys
  // come with #88.
  const shown = useMemo(
    () => books.filter((b) => b.hasEbook).sort((a, b) => b.mtimeMs - a.mtimeMs),
    [books],
  );
  // The transcription queue fills these (#89–#91).
  const waiting: Book[] = [];
  const failed: Book[] = [];
  const rowsOf: Record<ViewId, Book[]> = {
    untranscribed: shown,
    queue: waiting,
    failed,
  };
  const list = rowsOf[view];
  const cur = Math.min(sel[view], Math.max(0, list.length - 1));
  const setCur = (i: number) =>
    setSel((x) => ({
      ...x,
      [view]: Math.max(0, Math.min(i, list.length - 1)),
    }));

  const quit = () => renderer.destroy();

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") return quit();
    if (key.name === "tab") {
      const step = key.shift ? VIEWS.length - 1 : 1;
      const i = VIEWS.findIndex((v) => v.id === view);
      return setView(VIEWS[(i + step) % VIEWS.length]!.id);
    }
    if (key.name === "up") return setCur(cur - 1);
    if (key.name === "down") return setCur(cur + 1);
    if (key.name === "pageup") return setCur(cur - PAGE);
    if (key.name === "pagedown") return setCur(cur + PAGE);
    if (key.sequence === "q") return quit();
  });

  const inner = width - 2;
  const runRows = height >= RUN_BOX_TWO_LINES_MIN_HEIGHT ? 2 : 1;
  const filterH = view === "untranscribed" ? 1 : 0;
  // header 4, views box edges 2, detail 1, run box 2 + rows, legend 1
  const listH = Math.max(0, height - 4 - 2 - filterH - 1 - (2 + runRows) - 1);
  const header = headerLines({
    totals,
    untranscribedWithEbook: books.filter((b) => b.hasEbook).length,
    storage,
    autoClean: true,
  });
  const selected = list[cur];

  return (
    <box flexDirection="column" width={width} height={height}>
      <Panel width={width} color={C.faint} title={LOGO}>
        {header.map((line, i) => (
          <Line key={i} width={inner} segs={pickFit(line, inner)} />
        ))}
      </Panel>
      <Panel
        width={width}
        height={listH + filterH + 2}
        color={C.faint}
        title={tabTitle(view, (v) => rowsOf[v].length)}
      >
        {filterH ? <Line width={inner} segs={filterSegs()} /> : null}
        <box flexDirection="column" height={listH}>
          {list.length ? (
            bookRows({ view, list, cur, w: inner - 1, h: listH })
          ) : (
            <Line
              segs={[s(`  ${VIEWS.find((v) => v.id === view)!.empty}`, C.dim)]}
            />
          )}
        </box>
      </Panel>
      <Line
        width={width}
        segs={selected ? [s(" ", C.dim), s(selected.name, C.dim)] : []}
      />
      <Panel
        width={width}
        color={C.faint}
        title={[s(" "), s(" ■ STOPPED ", C.text, true, C.faint), s(" ")]}
        right={[s(` done 0 · failed ${failed.length} `, C.dim)]}
      >
        {Array.from({ length: runRows }, (_, i) => (
          <Line key={i} width={inner} segs={[]} />
        ))}
      </Panel>
      <Line
        width={width}
        bg={C.bar}
        segs={legendSegs(
          [
            ["Tab", "view", 1],
            ["q", "quit", 2],
          ],
          width,
        )}
      />
    </box>
  );
}

// ── header ───────────────────────────────────────────────────────────────

/** The logo, a pilcrow and a sound wave, then the app's name. */
const LOGO: Seg[] = [
  s(" ¶) ", LOGO_RUST, true),
  s("Prosodio Transcribe ", C.text, true),
];

const key = (k: string) => s(k, C.key, true);
const label = (t: string) => s(` ${t.padEnd(6)}`, C.dim, true);
const count = (n: number) => s(formatCount(n), C.text, true);

/** The Books and Clean lines, each as [full, short]. */
function headerLines({
  totals,
  untranscribedWithEbook,
  storage,
  autoClean,
}: {
  totals: LibraryTotals;
  untranscribedWithEbook: number;
  storage: Storage;
  autoClean: boolean;
}): Array<[Seg[], Seg[]]> {
  const books: Seg[] = [
    label("Books"),
    s("m4b ", C.dim),
    count(totals.m4b),
    s("  ·  epub ", C.dim),
    count(totals.epub),
    s("  ·  vtt ", C.dim),
    count(totals.vtt),
    s("  ·  epub&!vtt ", C.dim),
    count(untranscribedWithEbook),
  ];
  const auto = s(
    autoClean ? "on" : "off",
    autoClean ? C.green : C.yellow,
    true,
  );
  const { cache, work } = storage;
  const clean: Seg[] = [
    label("Clean"),
    s("cache ", C.dim),
    s(`${cache.count} files ${formatSize(cache.bytes)}`),
    s("  ·  work ", C.dim),
    s(`${work.count} runs ${formatSize(work.bytes)}`),
    s("   "),
    key("X"),
    s(" clean now", C.dim),
    s("   "),
    key("T"),
    s(" auto-clean ", C.dim),
    auto,
  ];
  const cleanShort: Seg[] = [
    label("Clean"),
    s(`${formatSize(cache.bytes)} · ${formatSize(work.bytes)}  `),
    key("X"),
    s(" clean  ", C.dim),
    key("T"),
    s(" auto ", C.dim),
    auto,
  ];
  return [
    [books, books.slice(0, 6)],
    [clean, cleanShort],
  ];
}

const pickFit = ([full, short]: [Seg[], Seg[]], w: number) =>
  segLen(full) <= w ? full : short;

// ── views box ────────────────────────────────────────────────────────────

/** Tabs as the views box's title: the selected one bold on a raised
 * background, each with its count. */
function tabTitle(view: ViewId, countOf: (v: ViewId) => number): Seg[] {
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

function filterSegs(): Seg[] {
  return [
    s(" / ", C.key, true),
    s("search", C.dim),
    s("   ebook ", C.dim),
    s("required", C.text),
    s("   sort ", C.dim),
    s("newest", C.text),
  ];
}

/** The visible rows of a book list, `h` high and `w` wide, scrolled to keep
 * the selection a third of the way down. */
function bookRows({
  view,
  list,
  cur,
  w,
  h,
}: {
  view: ViewId;
  list: Book[];
  cur: number;
  w: number;
  h: number;
}) {
  const start = Math.max(0, Math.min(cur - Math.floor(h / 3), list.length - h));
  const cols = {
    size: w >= COLUMN_MIN_WIDTH.size,
    date: w >= COLUMN_MIN_WIDTH.date,
  };
  const fixed = 6 + (cols.date ? 11 : 0) + (cols.size ? 6 : 0);
  // Keep the columns next to the names instead of at the far edge.
  const longest = Math.max(20, ...list.map((b) => b.name.length));
  const nameW = Math.max(8, Math.min(w - fixed, longest + 1));
  return list.slice(start, start + h).map((b, j) => {
    const i = start + j;
    const on = i === cur;
    const mark =
      view === "queue"
        ? s(alignRight(String(i + 1), 2) + " ", C.dim)
        : s("   ");
    return (
      <Line
        key={b.path}
        bg={on ? C.sel : undefined}
        width={w}
        segs={[
          s(on ? "▌" : " ", C.accent),
          mark,
          s(fit(shortenName(b.name, nameW), nameW), C.text, on),
          s(b.hasEbook ? " ◆" : "  ", C.accent),
          ...(cols.date ? [s(" " + formatIsoDate(b.mtimeMs), C.dim)] : []),
          ...(cols.size
            ? [s(alignRight(formatSize(b.sizeBytes), 6), C.dim)]
            : []),
        ]}
      />
    );
  });
}

// ── legend ───────────────────────────────────────────────────────────────

/** The legend, dropping the highest-priority-number items (last first) until
 * it fits `w`. */
function legendSegs(items: LegendItem[], w: number): Seg[] {
  const build = () =>
    items.flatMap(([k, l]) => [s(` ${k}`, C.key, true), s(` ${l} `, C.dim)]);
  while (segLen(build()) > w && items.length > 1) {
    const worst = Math.max(...items.map((x) => x[2]));
    const last = items.findLastIndex((x) => x[2] === worst);
    items = items.filter((_, i) => i !== last);
  }
  return build();
}
