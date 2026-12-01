/**
 * /lab/epubtoc — ebook chapter targets across the corpus, one row per book,
 * corpus totals on top. Each book runs in the browser through the player's
 * chapter code (components/lab/epubtoc.ts): both TOC sources, every repair
 * candidate, and what each candidate rescues. Results live in the page only;
 * "Run all" measures the whole corpus.
 *
 * Dev-gated like the other lab pages: nothing fetches or imports epubjs
 * outside dev.
 */
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { CANDIDATES } from "#/lib/ebook-chapters";
import { fetchLibrary } from "#/server/library";
import { LabTable } from "#/components/lab/LabTable";
import {
  SAME_PAGE_CHARS,
  analyseBook,
  summarise,
} from "#/components/lab/epubtoc";
import type { CandidateName } from "#/lib/ebook-chapters";
import type { TocLoad, TocSource } from "#/lib/ebook-chapter-adapter";
import type { SourceSummary } from "#/components/lab/epubtoc";
import type { LabColumn } from "#/components/lab/LabTable";

export const Route = createFileRoute("/lab/epubtoc/")({
  component: EpubTocRoute,
});

function EpubTocRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-slate-400">EPUB TOC is dev-only.</p>;
  }
  return <EpubTocPage />;
}

/** Workers running books side by side. */
const CONCURRENCY = 3;

type TocStatus = TocLoad["status"];

interface BookResult {
  tocSource: TocSource | null;
  nav: { status: TocStatus; summary: SourceSummary | null };
  ncx: { status: TocStatus; summary: SourceSummary | null };
  ms: number;
}

type Live =
  | { status: "idle" }
  | { status: "queued" }
  | { status: "running" }
  | { status: "done"; result: BookResult }
  | { status: "error"; message: string };

interface Row {
  id: string;
  title: string;
  live: Live;
}

function resultOf(row: Row): BookResult | null {
  return row.live.status === "done" ? row.live.result : null;
}

/** The summary of the source the player reads. */
function mainSummary(result: BookResult | null): SourceSummary | null {
  if (!result?.tocSource) return null;
  return result[result.tocSource].summary;
}

function EpubTocPage() {
  const [rows, setRows] = useState<Array<Row> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const aliveRef = useRef(true);
  const cancelledRef = useRef(false);

  useEffect(() => {
    aliveRef.current = true;
    fetchLibrary()
      .then((library) => {
        if (!aliveRef.current) return;
        setRows(
          library.books
            .filter((book) => book.hasEpub)
            .map((book): Row => ({
              id: book.id,
              title: book.title,
              live: { status: "idle" },
            }))
            .sort((a, b) => a.title.localeCompare(b.title)),
        );
      })
      .catch((error: unknown) => {
        if (aliveRef.current) {
          setLoadError(error instanceof Error ? error.message : String(error));
        }
      });
    return () => {
      aliveRef.current = false;
      cancelledRef.current = true;
    };
  }, []);

  const totals = rows ? corpusTotals(rows) : null;
  useEffect(() => {
    (window as unknown as Record<string, unknown>).__epubTocTotals = totals;
  }, [totals]);

  function setLive(id: string, live: Live) {
    if (!aliveRef.current) return;
    setRows((prev) =>
      prev ? prev.map((row) => (row.id === id ? { ...row, live } : row)) : prev,
    );
  }

  async function runOne(id: string) {
    setLive(id, { status: "running" });
    try {
      const analysis = await analyseBook(id);
      setLive(id, {
        status: "done",
        result: {
          tocSource: analysis.tocSource,
          nav: {
            status: analysis.nav.load.status,
            summary: summarise(analysis.nav),
          },
          ncx: {
            status: analysis.ncx.load.status,
            summary: summarise(analysis.ncx),
          },
          ms: analysis.ms,
        },
      });
    } catch (error) {
      setLive(id, {
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function run(ids: Array<string>) {
    if (running || ids.length === 0) return;
    cancelledRef.current = false;
    const isCancelled = () => cancelledRef.current;
    setRunning(true);
    setElapsed(null);
    const started = performance.now();
    const queued = new Set(ids);
    setRows((prev) =>
      prev
        ? prev.map((row) =>
            queued.has(row.id) ? { ...row, live: { status: "queued" } } : row,
          )
        : prev,
    );
    const queue = [...ids];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        if (isCancelled()) return;
        await runOne(id);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (!aliveRef.current) return;
    setRows((prev) =>
      prev
        ? prev.map((row) =>
            row.live.status === "queued"
              ? { ...row, live: { status: "idle" } }
              : row,
          )
        : prev,
    );
    setElapsed(Math.round((performance.now() - started) / 1000));
    setRunning(false);
  }

  const button =
    "rounded border border-slate-600 px-2 py-1 text-xs text-slate-300 hover:text-white disabled:opacity-40";

  return (
    <div className="p-4" data-testid="epubtoc-page">
      <h2 className="mb-3 text-sm font-medium text-slate-300">
        EPUB TOC — ebook chapter targets, target repair
      </h2>
      <div className="mb-3 flex items-center gap-2">
        <button
          type="button"
          className={button}
          disabled={running || !rows}
          onClick={() => void run(rows?.map((row) => row.id) ?? [])}
        >
          Run all
        </button>
        <button
          type="button"
          className="rounded border border-rose-800 px-2 py-1 text-xs text-rose-400 hover:text-rose-300 disabled:opacity-40"
          disabled={!running}
          onClick={() => {
            cancelledRef.current = true;
          }}
        >
          Stop
        </button>
        {elapsed !== null && (
          <span className="text-xs text-slate-500">last run {elapsed}s</span>
        )}
      </div>

      {loadError && (
        <p className="text-xs text-rose-400">Load failed: {loadError}</p>
      )}
      {!rows && !loadError && (
        <p className="text-xs text-slate-500">Loading library…</p>
      )}
      {rows && totals && (
        <>
          <Totals totals={totals} rows={rows.length} />
          <LabTable
            rows={rows}
            rowKey={(row) => row.id}
            columns={buildColumns(running, (id) => void run([id]))}
            minWidthClassName="min-w-[1100px]"
          />
        </>
      )}
    </div>
  );
}

interface BookRef {
  id: string;
  title: string;
  note?: string;
}

interface CorpusTotals {
  done: number;
  errors: number;
  chapters: number;
  direct: number;
  wins: Record<CandidateName, number>;
  descendant: number;
  broken: number;
  externals: number;
  /** Books each candidate rescues that nothing else in the set does. */
  uniqueRescues: Record<CandidateName, Array<BookRef>>;
  /** Books where the candidate alone fixes a chapter epub.js leaves broken. */
  rescuesVsToday: Record<CandidateName, Array<BookRef>>;
  brokenToday: number;
  reads: Record<TocSource | "none", number>;
  nav: Record<TocStatus, number>;
  ncx: Record<TocStatus, number>;
  bothLoaded: number;
  ncxFewerBroken: Array<BookRef>;
  navFewerBroken: Array<BookRef>;
  navUnusableNcxLoaded: Array<BookRef>;
  conflicts: Array<BookRef>;
  close: Array<BookRef>;
  sameTarget: Array<BookRef>;
  brokenBooks: Array<BookRef>;
}

const STATUSES: Array<TocStatus> = ["loaded", "empty", "failed", "absent"];

function zero<TKey extends string>(
  keys: ReadonlyArray<TKey>,
): Record<TKey, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<TKey, number>;
}

function bookLists(): Record<CandidateName, Array<BookRef>> {
  return Object.fromEntries(
    CANDIDATES.map((c): [CandidateName, Array<BookRef>] => [c, []]),
  ) as Record<CandidateName, Array<BookRef>>;
}

function corpusTotals(rows: Array<Row>): CorpusTotals {
  const totals: CorpusTotals = {
    done: 0,
    errors: 0,
    chapters: 0,
    direct: 0,
    wins: zero(CANDIDATES),
    descendant: 0,
    broken: 0,
    externals: 0,
    uniqueRescues: bookLists(),
    rescuesVsToday: bookLists(),
    brokenToday: 0,
    reads: { nav: 0, ncx: 0, none: 0 },
    nav: zero(STATUSES),
    ncx: zero(STATUSES),
    bothLoaded: 0,
    ncxFewerBroken: [],
    navFewerBroken: [],
    navUnusableNcxLoaded: [],
    conflicts: [],
    close: [],
    sameTarget: [],
    brokenBooks: [],
  };
  for (const row of rows) {
    if (row.live.status === "error") totals.errors++;
    const result = resultOf(row);
    if (!result) continue;
    totals.done++;
    const ref = (note?: string): BookRef => ({
      id: row.id,
      title: row.title,
      note,
    });
    totals.reads[result.tocSource ?? "none"]++;
    totals.nav[result.nav.status]++;
    totals.ncx[result.ncx.status]++;
    const navSummary = result.nav.summary;
    const ncxSummary = result.ncx.summary;
    if (navSummary && ncxSummary) {
      totals.bothLoaded++;
      const navBroken = navSummary.outcomes.broken;
      const ncxBroken = ncxSummary.outcomes.broken;
      if (ncxBroken < navBroken) {
        totals.ncxFewerBroken.push(ref(`${navBroken}→${ncxBroken}`));
      } else if (navBroken < ncxBroken) {
        totals.navFewerBroken.push(ref(`${ncxBroken}→${navBroken}`));
      }
    }
    if (result.tocSource === "nav" && !navSummary && ncxSummary) {
      totals.navUnusableNcxLoaded.push(ref(result.nav.status));
    }
    const summary = mainSummary(result);
    if (!summary) continue;
    totals.chapters += summary.chapters;
    totals.direct += summary.outcomes.direct;
    for (const name of CANDIDATES) {
      totals.wins[name] += summary.outcomes[name];
    }
    for (const name of summary.uniqueRescues) {
      totals.uniqueRescues[name].push(ref());
    }
    for (const name of summary.rescuesVsToday) {
      totals.rescuesVsToday[name].push(ref());
    }
    totals.brokenToday += summary.brokenToday;
    totals.descendant += summary.outcomes.descendant;
    totals.broken += summary.outcomes.broken;
    totals.externals += summary.externals;
    if (summary.outcomes.broken > 0) {
      totals.brokenBooks.push(
        ref(`${summary.outcomes.broken}/${summary.chapters}`),
      );
    }
    if (summary.conflicts > 0)
      totals.conflicts.push(ref(`${summary.conflicts}`));
    if (summary.close > 0) {
      totals.close.push(ref(`${summary.close} · min ${summary.minGap}`));
    }
    if (summary.sameTarget > 0) {
      totals.sameTarget.push(ref(`${summary.sameTarget}`));
    }
  }
  return totals;
}

function BookList({ books }: { books: Array<BookRef> }) {
  if (books.length === 0) return null;
  return (
    <span className="text-slate-500">
      {" — "}
      {books.map((book, i) => (
        <span key={book.id}>
          {i > 0 && " · "}
          <Link
            to="/lab/epubtoc/$bookId"
            params={{ bookId: book.id }}
            className="underline hover:text-white"
          >
            {book.title}
          </Link>
          {book.note && <span className="text-slate-600"> ({book.note})</span>}
        </span>
      ))}
    </span>
  );
}

function Totals({ totals, rows }: { totals: CorpusTotals; rows: number }) {
  const statusLine = (counts: Record<TocStatus, number>) =>
    STATUSES.map((s) => `${s} ${counts[s]}`).join(" · ");
  return (
    <div
      className="mb-4 space-y-1 text-xs tabular-nums text-slate-300"
      data-testid="epubtoc-totals"
    >
      <p>
        {totals.done}/{rows} books run
        {totals.errors > 0 && (
          <span className="text-rose-400"> · {totals.errors} errors</span>
        )}{" "}
        · {totals.chapters} ebook chapters · direct {totals.direct} ·{" "}
        {CANDIDATES.map((name) => `${name} ${totals.wins[name]}`).join(" · ")} ·
        descendant {totals.descendant} · external dropped {totals.externals} ·{" "}
        <span className={totals.broken > 0 ? "text-rose-400" : ""}>
          broken {totals.broken}
        </span>{" "}
        in {totals.brokenBooks.length} books (epub.js's own reading leaves{" "}
        {totals.brokenToday} broken today)
      </p>
      <p className="text-slate-400">
        Rescues. toc-relative is the standard reading and always stays. A unique
        rescue is a book where the candidate fixes chapters that nothing else in
        the set fixes. "vs today" counts books where the candidate on its own
        fixes chapters that epub.js&apos;s reading leaves broken.
      </p>
      <ul className="ml-4">
        {CANDIDATES.map((name) => (
          <li key={name}>
            <span className="text-cyan-300">{name}</span>
            {name === "toc-relative" && " (standard, always kept)"}:{" "}
            {totals.wins[name]} chapters won · vs today{" "}
            {totals.rescuesVsToday[name].length} books · unique rescues{" "}
            {totals.uniqueRescues[name].length} books
            <BookList books={totals.uniqueRescues[name].slice(0, 25)} />
          </li>
        ))}
      </ul>
      <p>
        epub.js reads: nav {totals.reads.nav} · ncx {totals.reads.ncx} · none{" "}
        {totals.reads.none}
      </p>
      <p>nav: {statusLine(totals.nav)}</p>
      <p>ncx: {statusLine(totals.ncx)}</p>
      <p>
        both loaded {totals.bothLoaded} · NCX fewer broken{" "}
        {totals.ncxFewerBroken.length}
        <BookList books={totals.ncxFewerBroken} />
      </p>
      <p>
        nav fewer broken {totals.navFewerBroken.length}
        <BookList books={totals.navFewerBroken} />
      </p>
      <p>
        nav read but unusable, NCX loaded {totals.navUnusableNcxLoaded.length}
        <BookList books={totals.navUnusableNcxLoaded} />
      </p>
      <p>
        TOC-relative vs epub.js&apos;s reading lead to different files:{" "}
        {totals.conflicts.length} books
        <BookList books={totals.conflicts} />
      </p>
      <p>
        Same page candidates (targets ≤ {SAME_PAGE_CHARS} chars apart in one
        file): {totals.close.length} books
        <BookList books={totals.close.slice(0, 25)} />
      </p>
      <p>
        Entries sharing one target exactly: {totals.sameTarget.length} books
      </p>
      <p>
        Broken left: {totals.brokenBooks.length} books
        <BookList books={totals.brokenBooks} />
      </p>
    </div>
  );
}

const STATUS_GLYPH: Record<TocStatus, string> = {
  loaded: "✓",
  empty: "∅",
  failed: "✗",
  absent: "—",
};

function count(
  row: Row,
  pick: (summary: SourceSummary) => number | null,
): string | number {
  const summary = mainSummary(resultOf(row));
  if (!summary) return "";
  const value = pick(summary);
  return value === null || value === 0 ? "·" : value;
}

function buildColumns(
  running: boolean,
  runRow: (id: string) => void,
): Array<LabColumn<Row>> {
  return [
    {
      header: "title",
      className: "max-w-[260px] truncate text-slate-300",
      cell: (row) => (
        <Link
          to="/lab/epubtoc/$bookId"
          params={{ bookId: row.id }}
          className="underline hover:text-white"
        >
          {row.title}
        </Link>
      ),
    },
    {
      header: "reads",
      className: "text-slate-400",
      cell: (row) => resultOf(row)?.tocSource ?? "",
    },
    {
      header: "nav",
      className: "text-slate-400",
      cell: (row) => {
        const result = resultOf(row);
        return result ? STATUS_GLYPH[result.nav.status] : "";
      },
    },
    {
      header: "ncx",
      className: "text-slate-400",
      cell: (row) => {
        const result = resultOf(row);
        return result ? STATUS_GLYPH[result.ncx.status] : "";
      },
    },
    {
      header: "chapters",
      className: "tabular-nums text-slate-300",
      cell: (row) => count(row, (s) => s.chapters),
    },
    {
      header: "levels",
      className: "tabular-nums text-slate-400",
      cell: (row) => count(row, (s) => s.levels),
    },
    {
      header: "multi files",
      className: "tabular-nums text-slate-400",
      cell: (row) => count(row, (s) => s.multiChapterFiles),
    },
    {
      header: "direct",
      className: "tabular-nums text-emerald-400",
      cell: (row) => count(row, (s) => s.outcomes.direct),
    },
    ...CANDIDATES.map((name): LabColumn<Row> => ({
      header: name,
      className: "tabular-nums text-cyan-300",
      cell: (row) => count(row, (s) => s.outcomes[name]),
    })),
    {
      header: "descendant",
      className: "tabular-nums text-slate-400",
      cell: (row) => count(row, (s) => s.outcomes.descendant),
    },
    {
      header: "external",
      className: "tabular-nums text-slate-400",
      cell: (row) => count(row, (s) => s.externals),
    },
    {
      header: "broken",
      className: "tabular-nums font-semibold text-rose-400",
      cell: (row) => count(row, (s) => s.outcomes.broken),
    },
    {
      header: "conflicts",
      className: "tabular-nums text-amber-400",
      cell: (row) => count(row, (s) => s.conflicts),
    },
    {
      header: "min gap",
      className: "tabular-nums text-slate-400",
      cell: (row) => {
        const summary = mainSummary(resultOf(row));
        return summary?.minGap ?? "";
      },
    },
    {
      header: "ms",
      className: "tabular-nums text-slate-500",
      cell: (row) => resultOf(row)?.ms ?? "",
    },
    {
      header: "status",
      className: "max-w-[200px] truncate",
      cell: (row) => {
        switch (row.live.status) {
          case "idle":
            return <span className="text-slate-600">—</span>;
          case "queued":
            return <span className="text-slate-500">queued</span>;
          case "running":
            return <span className="text-slate-400">running…</span>;
          case "done":
            return <span className="text-emerald-400">done</span>;
          case "error":
            return (
              <span className="text-rose-400">error: {row.live.message}</span>
            );
        }
      },
    },
    {
      header: "",
      cell: (row) => (
        <button
          type="button"
          onClick={() => runRow(row.id)}
          disabled={running}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-white disabled:opacity-40"
        >
          Run
        </button>
      ),
    },
  ];
}
