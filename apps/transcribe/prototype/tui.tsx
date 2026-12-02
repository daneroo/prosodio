/** @jsxImportSource @opentui/react */
// PROTOTYPE (throwaway): look and feel of `transcribe.ts --tui`.
// Three layouts, cycled with `v`: A tabs, B split, C run-first.
// Real library (read-only), fake transcription. Run: bun run prototype
// Deleted before the spec's PR.
import { createCliRenderer, TextAttributes } from "@opentui/core";
import {
  createRoot,
  useKeyboard,
  useRenderer,
  useTerminalDimensions,
} from "@opentui/react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type Book,
  type LibraryCounts,
  loadLibrary,
  gib,
  hm,
  hms,
  isoDate,
  probeDuration,
  readStorage,
  shortenName,
} from "./data.ts";

// ── palette ──────────────────────────────────────────────────────────────
const C = {
  text: "#c0caf5",
  dim: "#6b7089",
  faint: "#3b4261",
  accent: "#7aa2f7",
  key: "#ff9e64",
  green: "#9ece6a",
  yellow: "#e0af68",
  red: "#f7768e",
  bar: "#1f2335",
  raised: "#292e42",
  sel: "#2d3f76",
};
const BOLD = TextAttributes.BOLD;

type Seg = { t: string; fg?: string; bg?: string; b?: boolean };
const s = (t: string, fg?: string, b?: boolean, bg?: string): Seg => ({
  t,
  fg,
  b,
  bg,
});
const segLen = (segs: Seg[]) => segs.reduce((n, x) => n + x.t.length, 0);

function Line({
  segs,
  bg,
  width,
}: {
  segs: Seg[];
  bg?: string;
  width?: number;
}) {
  const pad = width ? Math.max(0, width - segLen(segs)) : 0;
  return (
    <box height={1} backgroundColor={bg} flexShrink={0}>
      <text>
        {segs.map((x, i) => (
          <span
            key={i}
            fg={x.fg ?? C.text}
            bg={x.bg}
            attributes={x.b ? BOLD : 0}
          >
            {x.t}
          </span>
        ))}
        {pad ? <span>{" ".repeat(pad)}</span> : null}
      </text>
    </box>
  );
}

/**
 * A rounded box whose top edge is drawn by hand, so its title can mix colors:
 * ╭─ title ───────── right ─╮
 */
function Panel({
  width,
  height,
  color,
  title,
  right = [],
  children,
}: {
  width: number;
  height?: number;
  color: string;
  title: Seg[];
  right?: Seg[];
  children: ReactNode;
}) {
  const fill = Math.max(1, width - 4 - segLen(title) - segLen(right));
  return (
    <box flexDirection="column" width={width} height={height} flexShrink={0}>
      <Line
        segs={[
          s("╭─", color),
          ...title,
          s("─".repeat(fill), color),
          ...right,
          s("─╮", color),
        ]}
      />
      <box
        flexDirection="column"
        flexGrow={1}
        border={["left", "right", "bottom"]}
        borderStyle="rounded"
        borderColor={color}
      >
        {children}
      </box>
    </box>
  );
}

const fit = (t: string, w: number) =>
  t.length <= w
    ? t + " ".repeat(w - t.length)
    : t.slice(0, Math.max(0, w - 1)) + "…";
const right = (t: string, w: number) =>
  t.length >= w ? t.slice(0, w) : " ".repeat(w - t.length) + t;

// ── model ────────────────────────────────────────────────────────────────
type View = "untranscribed" | "queue" | "failed";
type Sort = "newest" | "oldest" | "a-z" | "z-a";
type Status = "stopped" | "running" | "stopping";
interface Active {
  book: Book;
  step: "to-wav" | "transcribe";
  percent: number;
  startedAt: number;
  /** Fake failure point in transcription, or null to succeed. */
  failAt: number | null;
}
interface Failed {
  book: Book;
  work: string | null;
}

// "rust on midnight" logo color: oklch(0.67 0.13 52) in packages/logo/colors.ts.
const LOGO_RUST = "#d37c43";
const VIEWS: View[] = ["untranscribed", "queue", "failed"];
const SORTS: Sort[] = ["newest", "oldest", "a-z", "z-a"];
const FAKE_WAV_SEC = 3;
const FAKE_TRANSCRIBE_SEC = 18;
const FAKE_FAIL_PROBABILITY = 0.5;

function App({
  library,
  counts = { m4b: 0, epub: 0, vtt: 0 },
}: {
  library: Book[];
  counts?: LibraryCounts;
}) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [variant, setVariant] = useState<"A" | "B" | "C">("A");
  const [view, setView] = useState<View>("untranscribed");
  const [books, setBooks] = useState(library);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [ebookOnly, setEbookOnly] = useState(true);
  const [sort, setSort] = useState<Sort>("newest");
  const [showDur, setShowDur] = useState(false);
  const [durations, setDurations] = useState(new Map<string, number | null>());
  const [sel, setSel] = useState({ untranscribed: 0, queue: 0, failed: 0 });
  const [waiting, setWaiting] = useState<Book[]>([]);
  const [status, setStatus] = useState<Status>("stopped");
  const [active, setActive] = useState<Active | null>(null);
  const [failed, setFailed] = useState<Failed[]>([]);
  const [done, setDone] = useState(0);
  const [autoClean, setAutoClean] = useState(true);
  const [storage, setStorage] = useState(readStorage);
  const [confirm, setConfirm] = useState<null | {
    text: string;
    run: () => void;
  }>(null);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(Date.now());

  const flash = (m: string) => {
    setMessage(m);
    setTimeout(() => setMessage((cur) => (cur === m ? "" : cur)), 2500);
  };

  // ── derived lists
  const shown = useMemo(() => {
    const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
    const list = books.filter(
      (b) =>
        (!ebookOnly || b.hasEbook) &&
        terms.every((t) => b.path.toLowerCase().includes(t)),
    );
    const by: Record<Sort, (a: Book, b: Book) => number> = {
      newest: (a, b) => b.mtimeMs - a.mtimeMs,
      oldest: (a, b) => a.mtimeMs - b.mtimeMs,
      "a-z": (a, b) => a.name.localeCompare(b.name),
      "z-a": (a, b) => b.name.localeCompare(a.name),
    };
    return list.sort(by[sort]);
  }, [books, search, ebookOnly, sort]);
  const queued = new Set(waiting.map((b) => b.path));
  const failedSet = new Set(failed.map((f) => f.book.path));
  const rows =
    view === "untranscribed"
      ? shown.length
      : view === "queue"
        ? waiting.length
        : failed.length;
  const cur = Math.min(sel[view], Math.max(0, rows - 1));
  const setCur = (i: number) =>
    setSel((x) => ({ ...x, [view]: Math.max(0, Math.min(i, rows - 1)) }));

  // ── duration probe (real ffprobe, background, 4 at a time)
  const probing = showDur
    ? shown.filter((b) => !durations.has(b.path)).length
    : 0;
  useEffect(() => {
    if (!showDur) return;
    let cancelled = false;
    const todo = shown.filter((b) => !durations.has(b.path));
    let i = 0;
    const worker = async () => {
      while (!cancelled && i < todo.length) {
        const b = todo[i++]!;
        const d = await probeDuration(b.path).catch(() => null);
        if (!cancelled) setDurations((m) => new Map(m).set(b.path, d));
      }
    };
    void Promise.all([worker(), worker(), worker(), worker()]);
    return () => {
      cancelled = true;
    };
  }, [showDur, shown]);

  // ── fake runner
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (active) {
      const el = (now - active.startedAt) / 1000;
      if (active.step === "to-wav") {
        const p = Math.min(100, (el / FAKE_WAV_SEC) * 100);
        if (p >= 100)
          setActive({
            ...active,
            step: "transcribe",
            percent: 0,
            startedAt: now,
          });
        else if (Math.floor(p) !== active.percent)
          setActive({ ...active, percent: Math.floor(p) });
        return;
      }
      const p = Math.min(100, (el / FAKE_TRANSCRIBE_SEC) * 100);
      if (active.failAt !== null && p >= active.failAt) {
        setFailed((f) => [
          ...f,
          {
            book: active.book,
            work: `data/transcribe/work/${active.book.name}-${isoDate(now)}T…Z`,
          },
        ]);
        finish(false);
      } else if (p >= 100) {
        setBooks((bs) => bs.filter((b) => b.path !== active.book.path));
        setDone((d) => d + 1);
        finish(true);
      } else if (Math.floor(p) !== active.percent)
        setActive({ ...active, percent: Math.floor(p) });
      return;
    }
    if (status === "running") {
      const [next, ...rest] = waiting;
      if (!next) setStatus("stopped");
      else {
        setWaiting(rest);
        setActive({
          book: next,
          step: "to-wav",
          percent: 0,
          startedAt: now,
          failAt:
            Math.random() < FAKE_FAIL_PROBABILITY
              ? 10 + Math.random() * 80
              : null,
        });
      }
    } else if (status === "stopping") setStatus("stopped");
  }, [now]);
  function finish(ok: boolean) {
    setActive(null);
    if (status === "stopping") setStatus("stopped");
    flash(
      ok
        ? "Transcript written" +
            (autoClean ? " · work and cached WAV removed" : "")
        : "Book failed · next book",
    );
  }

  const quit = () => {
    renderer.destroy();
    process.exit(0);
  };
  const toggleQueue = () => {
    if (status === "stopped") {
      if (!waiting.length)
        return flash("Queue is empty · add books with ⏎ or A");
      setStatus("running");
    } else if (status === "running") {
      setStatus(active ? "stopping" : "stopped");
      if (active) flash("Stopping after this book · S again stops now");
    } else {
      // stop now: the interrupted book goes back to the front of the queue
      if (active) setWaiting((w) => [active.book, ...w]);
      setActive(null);
      setStatus("stopped");
      flash("Stopped now · interrupted book is back in the queue");
    }
  };

  useKeyboard((key) => {
    const ch = key.sequence;
    if (key.ctrl && key.name === "c")
      return active || status !== "stopped" ? toggleQueue() : quit();
    if (confirm) {
      if (key.name === "return") confirm.run();
      if (key.name === "return" || key.name === "escape") setConfirm(null);
      return;
    }
    if (searching) {
      if (key.name === "return" || key.name === "escape") setSearching(false);
      else if (key.name === "backspace") setSearch((x) => x.slice(0, -1));
      else if (ch && ch.length === 1 && ch >= " ") setSearch((x) => x + ch);
      setSel((x) => ({ ...x, untranscribed: 0 }));
      return;
    }
    if (ch === "v")
      return setVariant((v) => (v === "A" ? "B" : v === "B" ? "C" : "A"));
    if (key.name === "tab")
      return setView(
        (v) => VIEWS[(VIEWS.indexOf(v) + (key.shift ? 2 : 1)) % 3]!,
      );
    if (key.name === "up") return setCur(cur - 1);
    if (key.name === "down") return setCur(cur + 1);
    if (key.name === "pageup") return setCur(cur - 10);
    if (key.name === "pagedown") return setCur(cur + 10);
    if (ch === "S") return toggleQueue();
    if (ch === "T") return setAutoClean((a) => !a);
    if (ch === "X") {
      if (active) return flash("Clean when the queue is idle");
      const { cache, work } = storage;
      return setConfirm({
        text: `Delete cache ${cache.count} files ${gib(cache.bytes)} and work ${work.count} runs ${gib(work.bytes)}?`,
        run: () => {
          setStorage({
            cache: { count: 0, bytes: 0 },
            work: { count: 0, bytes: 0 },
          });
          setFailed((f) => f.map((x) => ({ ...x, work: null })));
          flash("Cache and work cleaned (prototype: nothing deleted)");
        },
      });
    }
    if (ch === "q")
      return active
        ? flash("A book is running · stop the queue first (S)")
        : quit();
    if (view === "untranscribed") {
      if (ch === "/") return setSearching(true);
      if (key.name === "escape") return setSearch("");
      if (ch === "e") return setEbookOnly((x) => !x);
      if (ch === "o") return setSort((x) => SORTS[(SORTS.indexOf(x) + 1) % 4]!);
      if (ch === "d") return setShowDur((x) => !x);
      if (key.name === "return") {
        // Toggle: queue or unqueue, then move on so ⏎ ⏎ ↓ ⏎ works.
        const b = shown[cur];
        if (!b) return;
        if (active?.book.path === b.path)
          return flash("Being transcribed · S stops the queue");
        const isQueued = queued.has(b.path);
        setWaiting((w) =>
          isQueued
            ? w.filter((x) => x.path !== b.path)
            : w.some((x) => x.path === b.path)
              ? w
              : [...w, b],
        );
        setCur(cur + 1);
        return flash(`${isQueued ? "Unqueued" : "Queued"} ${b.name}`);
      }
      if (ch === "A") {
        const add = shown.filter(
          (b) => !queued.has(b.path) && active?.book.path !== b.path,
        );
        if (!add.length) return flash("Nothing to add");
        return setConfirm({
          text: `Add ${add.length} books to the queue?`,
          run: () => {
            setWaiting((w) => [
              ...w,
              ...add.filter((b) => !w.some((x) => x.path === b.path)),
            ]);
            flash(`Queued ${add.length} books`);
          },
        });
      }
    }
    if (
      view === "queue" &&
      (key.name === "delete" || key.name === "backspace")
    ) {
      const b = waiting[cur];
      if (b) setWaiting((w) => w.filter((x) => x !== b));
    }
  });

  // ── pieces shared by the layouts
  const statusSeg =
    status === "running"
      ? s(" ▶ RUNNING ", C.bar, true, C.green)
      : status === "stopping"
        ? s(" ■ STOPPING ", C.bar, true, C.yellow)
        : s(" ■ STOPPED ", C.text, true, C.faint);

  const tabLabel = (v: View) => {
    const n =
      v === "untranscribed"
        ? shown.length
        : v === "queue"
          ? waiting.length
          : failed.length;
    const name =
      v === "untranscribed"
        ? "Untranscribed"
        : v === "queue"
          ? "Queue"
          : "Failed";
    return { name, n: String(n) };
  };
  // Two rows: labels, then a rule with the active tab underlined in heavy accent.
  const tabRows = (views: View[], w: number, rule: boolean) => {
    const labels: Seg[] = [s(" ")];
    const under: Seg[] = [s("─", C.faint)];
    for (const v of views) {
      const { name, n } = tabLabel(v);
      const on = v === view;
      const bg = on ? C.raised : undefined;
      const cell = [
        s(` ${name}`, on ? C.text : C.dim, on, bg),
        s(` ${n} `, on ? C.accent : C.faint, on, bg),
      ];
      labels.push(...cell, s("  "));
      under.push(
        s((on ? "━" : "─").repeat(segLen(cell)), on ? C.accent : C.faint),
        s("──", C.faint),
      );
    }
    under.push(s("─".repeat(Math.max(0, w - segLen(under))), C.faint));
    return (
      <>
        <Line width={w} segs={labels} />
        {rule ? <Line width={w} segs={under} /> : null}
      </>
    );
  };

  const storageSegs = [
    s("cache ", C.dim),
    s(`${storage.cache.count} files ${gib(storage.cache.bytes)}`),
    s("  work ", C.dim),
    s(`${storage.work.count} runs ${gib(storage.work.bytes)}`),
    s("  auto-clean ", C.dim),
    s(autoClean ? "on" : "off", autoClean ? C.green : C.yellow, true),
    s(`  done `, C.dim),
    s(String(done)),
  ];

  const titleLine = (w: number) => {
    const title = [
      // The logo: a pilcrow and a sound wave.
      s(" ¶)", LOGO_RUST, true),
      s(" "),
      s("Prosodio Transcribe", C.text, true),
    ];
    // Full summary, else sizes only, else nothing.
    const compact = [
      s("cache ", C.dim),
      s(gib(storage.cache.bytes)),
      s(" work ", C.dim),
      s(gib(storage.work.bytes)),
      s(" ", C.dim),
    ];
    let info = [...storageSegs, s(" ")];
    if (w - segLen(title) - segLen(info) < 2) info = compact;
    const gap = w - segLen(title) - segLen(info);
    return (
      <Line
        width={w}
        bg={C.bar}
        segs={gap >= 2 ? [...title, s(" ".repeat(gap)), ...info] : title}
      />
    );
  };

  const filterSegs = () => [
    s(" / ", C.key, true),
    searching
      ? s(search + "▌", C.text, true)
      : s(search || "search", search ? C.text : C.dim),
    s("   ebook ", C.dim),
    s(ebookOnly ? "required" : "any", C.text),
    s("   sort ", C.dim),
    s(sort, C.text),
    ...(showDur
      ? [
          s("   duration ", C.dim),
          s(
            probing
              ? `probing ${shown.length - probing}/${shown.length}`
              : "on",
            probing ? C.yellow : C.text,
          ),
        ]
      : []),
  ];

  const bar = (w: number, pct: number) => {
    const full = Math.round((Math.max(0, w) * pct) / 100);
    return [
      s("━".repeat(full), C.accent),
      s("─".repeat(Math.max(0, w - full)), C.faint),
    ];
  };
  const elapsed = active ? (now - active.startedAt) / 1000 : 0;
  const left =
    active && active.percent > 3
      ? (elapsed * (100 - active.percent)) / active.percent
      : null;

  const progressSegs = (w: number): Seg[] => {
    if (!active) {
      const what =
        status === "stopped"
          ? waiting.length
            ? `${waiting.length} waiting · S to start`
            : "queue empty · add books with ⏎ or A"
          : "starting…";
      return [statusSeg, s(" "), s(what, C.dim)];
    }
    const step = active.step === "to-wav" ? "to-wav 1/1" : "transcribe 1/1";
    const tail = ` ${right(String(active.percent), 3)}% ${hms(elapsed)}${left !== null ? ` ~${hms(left)}` : ""} `;
    const barW = Math.max(8, Math.min(30, Math.floor(w * 0.18)));
    const nameW = Math.max(
      10,
      w - segLen([statusSeg]) - 1 - step.length - 2 - barW - tail.length - 1,
    );
    return [
      statusSeg,
      s(" "),
      s(fit(shortenName(active.book.name, nameW), nameW), C.text, true),
      s(` ${step} `, C.dim),
      ...bar(barW, active.percent),
      s(tail, C.text),
    ];
  };

  const legendItems = (): Array<[string, string, number]> => {
    const common: Array<[string, string, number]> = [
      [
        "S",
        status === "stopped"
          ? "start"
          : status === "running"
            ? "stop"
            : "stop now",
        0,
      ],
      ["Tab", "view", 1],
      ["q", "quit", 2],
      ["v", "layout", 3],
    ];
    if (searching)
      return [
        ["⏎", "done", 0],
        ["Esc", "done", 0],
        ["⌫", "erase", 0],
      ];
    if (confirm)
      return [
        ["⏎", "yes", 0],
        ["Esc", "no", 0],
      ];
    const local: Array<[string, string, number]> =
      view === "untranscribed"
        ? [
            ["⏎", "queue/unqueue", 0],
            ["A", "add all", 1],
            ["/", "search", 1],
            ["e", "ebook", 2],
            ["o", "sort", 2],
            ["d", "duration", 4],
          ]
        : view === "queue"
          ? [["Del", "remove", 0]]
          : [];
    return [...local, ...common];
  };
  const legendSegs = (w: number): Seg[] => {
    let items = legendItems();
    const build = () =>
      items.flatMap(([k, l]) => [s(` ${k}`, C.key, true), s(` ${l} `, C.dim)]);
    while (segLen(build()) > w && items.length > 1) {
      const worst = Math.max(...items.map((x) => x[2]));
      items = items.filter(
        (x, i) =>
          x[2] !== worst || i !== items.findLastIndex((y) => y[2] === worst),
      );
    }
    return build();
  };

  const detailSegs = (): Seg[] => {
    if (confirm)
      return [s(" ? ", C.yellow, true), s(confirm.text, C.yellow, true)];
    if (message) return [s(" · ", C.yellow), s(message, C.yellow)];
    if (view === "failed") {
      const f = failed[cur];
      return f ? [s(" work ", C.dim), s(f.work ?? "work cleaned", C.dim)] : [];
    }
    const b = view === "untranscribed" ? shown[cur] : waiting[cur];
    return b ? [s(" ", C.dim), s(b.name, C.dim)] : [];
  };

  // rows of the current view
  const listRows = (w: number, h: number) => {
    const start = Math.max(0, Math.min(cur - Math.floor(h / 3), rows - h));
    const out: ReactNode[] = [];
    const cols = {
      dur: showDur && view !== "failed" && w >= 70,
      size: w >= 62,
      date: w >= 52,
    };
    const fixed =
      6 + (cols.date ? 11 : 0) + (cols.size ? 6 : 0) + (cols.dur ? 8 : 0);
    // Keep the columns next to the names instead of at the far edge.
    const longest = Math.max(
      20,
      ...(view === "untranscribed" ? shown : waiting).map((b) => b.name.length),
    );
    const nameW = Math.max(8, Math.min(w - fixed, longest + 1));
    for (let i = start; i < Math.min(rows, start + h); i++) {
      const on = i === cur;
      const bg = on ? C.sel : undefined;
      if (view === "failed") {
        const f = failed[i]!;
        out.push(
          <Line
            key={i}
            bg={bg}
            width={w}
            segs={[
              s(on ? "▌" : " ", C.accent),
              s(" ✗ ", C.red, true),
              s(fit(shortenName(f.book.name, w - 5), w - 5), C.text, on),
            ]}
          />,
        );
        continue;
      }
      const b = view === "untranscribed" ? shown[i]! : waiting[i]!;
      const mark =
        active?.book.path === b.path
          ? s(" ▶ ", C.green, true)
          : view === "untranscribed" && queued.has(b.path)
            ? s(" • ", C.accent, true)
            : failedSet.has(b.path)
              ? s(" ✗ ", C.red, true)
              : view === "queue"
                ? s(right(String(i + 1), 2) + " ", C.dim)
                : s("   ");
      const d = durations.get(b.path);
      out.push(
        <Line
          key={i}
          bg={bg}
          width={w}
          segs={[
            s(on ? "▌" : " ", C.accent),
            mark,
            s(fit(shortenName(b.name, nameW), nameW), C.text, on),
            s(b.hasEbook ? " ◆" : "  ", C.accent),
            ...(cols.date ? [s(" " + isoDate(b.mtimeMs), C.dim)] : []),
            ...(cols.size ? [s(right(gib(b.sizeBytes), 6), C.dim)] : []),
            ...(cols.dur
              ? [
                  s(
                    right(d === undefined ? "…" : d === null ? "?" : hm(d), 8),
                    d === undefined ? C.faint : C.text,
                  ),
                ]
              : []),
          ]}
        />,
      );
    }
    if (!rows)
      out.push(
        <Line
          key="empty"
          segs={[
            s(
              view === "failed"
                ? "  No failures"
                : view === "queue"
                  ? "  Queue is empty · add books from Untranscribed"
                  : "  No books match",
              C.dim,
            ),
          ]}
        />,
      );
    return out;
  };

  // ── layouts
  if (width < 40 || height < 8) {
    return (
      <box flexDirection="column">
        <Line segs={[s(" enlarge pane ", C.yellow, true)]} />
        <Line segs={progressSegs(width)} />
      </box>
    );
  }

  if (variant === "B" && width >= 100) {
    const sideW = Math.min(46, Math.floor(width * 0.38));
    const leftW = width - sideW;
    const bodyH = height - 6;
    const listView: View = view === "queue" ? "untranscribed" : view;
    const qRows = Math.max(0, bodyH - 9);
    return (
      <box flexDirection="column" width={width} height={height}>
        {titleLine(width)}
        {tabRows(["untranscribed", "failed"], width, true)}
        <box flexDirection="row" height={bodyH}>
          <box
            flexDirection="column"
            width={leftW}
            border
            borderStyle="rounded"
            borderColor={C.faint}
            title={listView === "failed" ? " Failed " : " Untranscribed "}
          >
            {listView === "untranscribed" ? <Line segs={filterSegs()} /> : null}
            {listRows(
              leftW - 2,
              bodyH - 2 - (listView === "untranscribed" ? 1 : 0),
            )}
          </box>
          <box
            flexDirection="column"
            width={sideW}
            border
            borderStyle="rounded"
            borderColor={active ? C.green : C.faint}
            title={` Queue · ${status} `}
          >
            {active ? (
              <>
                <Line
                  segs={[
                    s("▶ ", C.green, true),
                    s(
                      fit(shortenName(active.book.name, sideW - 4), sideW - 4),
                      C.text,
                      true,
                    ),
                  ]}
                />
                <Line
                  segs={[
                    s(
                      active.step === "to-wav"
                        ? "  converting to WAV"
                        : "  transcribing",
                      C.dim,
                    ),
                  ]}
                />
                <Line
                  segs={[
                    s("  "),
                    ...bar(sideW - 10, active.percent),
                    s(right(`${active.percent}%`, 5), C.text, true),
                  ]}
                />
                <Line
                  segs={[
                    s(
                      `  ${hms(elapsed)} elapsed${left !== null ? ` · ~${hms(left)} left` : ""}`,
                      C.dim,
                    ),
                  ]}
                />
              </>
            ) : (
              <>
                <Line
                  segs={[
                    s("■ ", C.dim),
                    s(waiting.length ? "S to start" : "empty", C.dim),
                  ]}
                />
                <Line segs={[]} />
                <Line segs={[]} />
                <Line segs={[]} />
              </>
            )}
            <Line segs={[s(`  next · ${waiting.length} waiting`, C.dim)]} />
            {waiting.slice(0, qRows).map((b, i) => (
              <Line
                key={b.path}
                segs={[
                  s(right(String(i + 1), 3) + " ", C.dim),
                  s(fit(shortenName(b.name, sideW - 7), sideW - 7)),
                ]}
              />
            ))}
          </box>
        </box>
        <Line width={width} segs={detailSegs()} />
        <Line width={width} bg={C.bar} segs={legendSegs(width)} />
        <Line
          width={width}
          bg={C.bar}
          segs={[statusSeg, s("  layout B · split (≥100 cols)", C.dim)]}
        />
      </box>
    );
  }

  if (variant === "C" && height >= 16) {
    const panelH = 5;
    const listH = height - panelH - 2 - (view === "untranscribed" ? 1 : 0) - 3;
    const barW = width - 12;
    return (
      <box flexDirection="column" width={width} height={height}>
        <box
          flexDirection="column"
          height={panelH}
          border
          borderStyle="rounded"
          borderColor={active ? C.green : C.faint}
          title={` ¶) Prosodio Transcribe · ${status} `}
          titleColor={C.accent}
        >
          {active ? (
            <>
              <Line
                segs={[
                  s("▶ ", C.green, true),
                  s(
                    fit(shortenName(active.book.name, width - 6), width - 6),
                    C.text,
                    true,
                  ),
                ]}
              />
              <Line
                segs={[
                  s("  "),
                  ...bar(barW, active.percent),
                  s(right(`${active.percent}%`, 6), C.text, true),
                ]}
              />
              <Line
                segs={[
                  s(
                    `  ${active.step === "to-wav" ? "converting to WAV" : "transcribing"} · ${hms(elapsed)} elapsed${left !== null ? ` · ~${hms(left)} left` : ""} · ${waiting.length} waiting · done ${done}`,
                    C.dim,
                  ),
                ]}
              />
            </>
          ) : (
            <>
              <Line
                segs={[
                  s("■ ", C.dim),
                  s(
                    waiting.length
                      ? `${waiting.length} waiting · S to start`
                      : "queue empty · add books with ⏎ or A",
                    C.dim,
                  ),
                ]}
              />
              <Line segs={[s("  "), ...bar(barW, 0)]} />
              <Line segs={storageSegs} />
            </>
          )}
        </box>
        {tabRows(VIEWS, width, true)}
        {view === "untranscribed" ? <Line segs={filterSegs()} /> : null}
        <box flexDirection="column" height={listH}>
          {listRows(width, listH)}
        </box>
        <Line width={width} segs={detailSegs()} />
        <Line width={width} bg={C.bar} segs={legendSegs(width)} />
        <Line
          width={width}
          bg={C.bar}
          segs={[s(" layout C · run-first ", C.dim)]}
        />
      </box>
    );
  }

  // A: three boxes. Top: storage and options, each with its key. Middle: the
  // views, as tabs in its top edge. Bottom: the run. Also the fallback when B
  // or C do not fit.
  const inner = width - 2;
  const runRows = height >= 18 ? 2 : 1;
  const filterH = view === "untranscribed" ? 1 : 0;
  const listH = height - 4 - 2 - filterH - 1 - (2 + runRows) - 1;
  const runColor =
    status === "running" ? C.green : status === "stopping" ? C.yellow : C.faint;
  const logo = [
    s(" ¶) ", LOGO_RUST, true),
    s("Prosodio Transcribe ", C.text, true),
  ];
  const k = (key: string) => s(key, C.key, true);
  const label = (t: string) => s(` ${t.padEnd(6)}`, C.dim, true);
  const n = (v: number) => s(v.toLocaleString("en-US"), C.text, true);
  const booksLine: Seg[] = [
    label("Books"),
    s("m4b ", C.dim),
    n(counts.m4b),
    s("  ·  epub ", C.dim),
    n(counts.epub),
    s("  ·  vtt ", C.dim),
    n(counts.vtt + done),
    s("  ·  untranscribed with ebook ", C.dim),
    n(books.filter((b) => b.hasEbook).length),
  ];
  const booksShort: Seg[] = booksLine.slice(0, 6);
  const cleanLine: Seg[] = [
    label("Clean"),
    s("cache ", C.dim),
    s(`${storage.cache.count} files ${gib(storage.cache.bytes)}`),
    s("  ·  work ", C.dim),
    s(`${storage.work.count} runs ${gib(storage.work.bytes)}`),
    s("   "),
    k("X"),
    s(" clean now", C.dim),
    s("   "),
    k("T"),
    s(" auto-clean ", C.dim),
    s(autoClean ? "on" : "off", autoClean ? C.green : C.yellow, true),
  ];
  const cleanShort: Seg[] = [
    label("Clean"),
    s(`${gib(storage.cache.bytes)} · ${gib(storage.work.bytes)}  `),
    k("X"),
    s(" clean  ", C.dim),
    k("T"),
    s(" auto ", C.dim),
    s(autoClean ? "on" : "off", autoClean ? C.green : C.yellow, true),
  ];
  const runLines = (): Seg[][] => {
    if (!active) {
      const what = waiting.length
        ? `${waiting.length} waiting · S to start`
        : "queue empty · ⏎ queues the selected book";
      return runRows === 1
        ? [[s(" "), s(what, C.dim)]]
        : [[s(" "), s(what, C.dim)], []];
    }
    const step =
      active.step === "to-wav" ? " converting to WAV 1/1" : " transcribing 1/1";
    const tail = ` ${right(`${active.percent}%`, 4)}  ${hms(elapsed)}${left !== null ? ` · ~${hms(left)} left` : ""} `;
    if (runRows === 1) {
      const barW = Math.max(6, Math.floor(inner * 0.2));
      const nameW = Math.max(8, inner - 2 - barW - tail.length);
      return [
        [
          s(" "),
          s(fit(shortenName(active.book.name, nameW), nameW), C.text, true),
          s(" "),
          ...bar(barW, active.percent),
          s(tail, C.text),
        ],
      ];
    }
    const nameW = Math.max(8, inner - 2 - step.length);
    return [
      [
        s(" "),
        s(fit(shortenName(active.book.name, nameW), nameW), C.text, true),
        s(step, C.dim),
      ],
      [
        s(" "),
        ...bar(Math.max(4, inner - 1 - tail.length), active.percent),
        s(tail, C.text),
      ],
    ];
  };
  // Tabs as the list box's title: the selected one bold, with its count.
  const tabTitle = VIEWS.flatMap((v, i) => {
    const { name, n } = tabLabel(v);
    const on = v === view;
    return [
      ...(i ? [s("─", C.faint)] : []),
      s(` ${name} (${n}) `, on ? C.text : C.dim, on, on ? C.raised : undefined),
    ];
  });
  return (
    <box flexDirection="column" width={width} height={height}>
      <Panel width={width} color={C.faint} title={logo}>
        <Line
          width={inner}
          segs={segLen(booksLine) <= inner ? booksLine : booksShort}
        />
        <Line
          width={inner}
          segs={segLen(cleanLine) <= inner ? cleanLine : cleanShort}
        />
      </Panel>
      <Panel
        width={width}
        height={listH + filterH + 2}
        color={C.faint}
        title={tabTitle}
      >
        {filterH ? <Line width={inner} segs={filterSegs()} /> : null}
        <box flexDirection="column" height={listH}>
          {listRows(inner - 1, listH)}
        </box>
      </Panel>
      <Line width={width} segs={detailSegs()} />
      <Panel
        width={width}
        color={runColor}
        title={[s(" "), statusSeg, s(" ")]}
        right={[s(` done ${done} · failed ${failed.length} `, C.dim)]}
      >
        {runLines().map((segs, i) => (
          <Line key={i} width={inner} segs={segs} />
        ))}
      </Panel>
      <Line width={width} bg={C.bar} segs={legendSegs(width)} />
    </box>
  );
}

export { App };

if (import.meta.main) {
  const { books: library, counts } = loadLibrary();
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    screenMode: "alternate-screen",
  });
  createRoot(renderer).render(<App library={library} counts={counts} />);
}
