/**
 * /lab/epubtoc/$bookId — one row per ebook chapter of one book: label (by
 * depth), target as written, the winning candidate, whether its anchor was
 * found, and where it lands. Expanding a row shows every candidate reading.
 * Runs on load, through the player's chapter code (components/lab/epubtoc.ts);
 * the nav and the NCX can each be viewed when both load.
 *
 * Dev-gated like the other lab pages.
 */
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { candidateHolds } from "#/lib/ebook-chapters";
import { fetchBook } from "#/server/library";
import { LabTable } from "#/components/lab/LabTable";
import { analyseBook, outcomes, summarise } from "#/components/lab/epubtoc";
import type {
  Candidate,
  TargetResolution,
  TocEntry,
} from "#/lib/ebook-chapters";
import type {
  ChapterTargets,
  TocLoad,
  TocSource,
} from "#/lib/ebook-chapter-adapter";
import type {
  BookTocAnalysis,
  Outcome,
  TodayReading,
} from "#/components/lab/epubtoc";
import type { LabColumn } from "#/components/lab/LabTable";

export const Route = createFileRoute("/lab/epubtoc/$bookId")({
  component: EpubTocBookRoute,
});

function EpubTocBookRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-slate-400">EPUB TOC is dev-only.</p>;
  }
  return <EpubTocBookPage />;
}

type PageState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; analysis: BookTocAnalysis };

function EpubTocBookPage() {
  const { bookId } = Route.useParams();
  const [title, setTitle] = useState<string | null>(null);
  const [state, setState] = useState<PageState>({ status: "loading" });
  const [source, setSource] = useState<TocSource | null>(null);

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    setState({ status: "loading" });
    setSource(null);
    fetchBook({ data: bookId })
      .then((book) => {
        if (!isCancelled()) setTitle(book.title);
      })
      .catch(() => {
        /* the title is a nicety */
      });
    analyseBook(bookId)
      .then((analysis) => {
        if (isCancelled()) return;
        (window as unknown as Record<string, unknown>).__epubTocBook = analysis;
        setState({ status: "done", analysis });
        setSource(analysis.tocSource);
      })
      .catch((error: unknown) => {
        if (!isCancelled()) {
          setState({
            status: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookId]);

  return (
    <div className="p-4" data-testid="epubtoc-book">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-medium text-slate-300">
          EPUB TOC — {title ?? bookId}
        </h2>
        <Link
          to="/lab/epubtoc"
          className="text-xs text-slate-400 underline hover:text-slate-300"
        >
          all books
        </Link>
      </div>
      {state.status === "loading" && (
        <p className="text-xs text-slate-500">Checking ebook chapters…</p>
      )}
      {state.status === "error" && (
        <p className="text-xs text-rose-400">Failed: {state.message}</p>
      )}
      {state.status === "done" && (
        <BookReport
          analysis={state.analysis}
          source={source}
          onSource={setSource}
        />
      )}
    </div>
  );
}

function loadLine(load: TocLoad): string {
  switch (load.status) {
    case "absent":
      return "absent";
    case "empty":
      return `empty (${load.path})`;
    case "failed":
      return `failed: ${load.error} (${load.path})`;
    case "loaded":
      return `loaded (${load.path})`;
  }
}

function BookReport({
  analysis,
  source,
  onSource,
}: {
  analysis: BookTocAnalysis;
  source: TocSource | null;
  onSource: (source: TocSource) => void;
}) {
  const shown = source ? analysis[source] : null;
  const summary = shown ? summarise(shown) : null;
  return (
    <div className="space-y-3">
      <div className="space-y-1 text-xs text-slate-400">
        <p>
          epub.js reads:{" "}
          <span className="text-slate-200">{analysis.tocSource ?? "none"}</span>{" "}
          · {analysis.ms} ms
        </p>
        {(["nav", "ncx"] as const).map((name) => (
          <p key={name}>
            <button
              type="button"
              disabled={analysis[name].targets === null}
              aria-pressed={source === name}
              onClick={() => onSource(name)}
              className={`mr-2 rounded border px-2 py-0.5 disabled:opacity-40 ${
                source === name
                  ? "border-cyan-500 text-cyan-300"
                  : "border-slate-700 text-slate-400 hover:text-slate-200"
              }`}
            >
              {name}
            </button>
            {loadLine(analysis[name].load)}
          </p>
        ))}
      </div>
      {summary && (
        <p className="text-xs tabular-nums text-slate-300">
          {summary.chapters} ebook chapters · {summary.levels} levels ·{" "}
          {summary.multiChapterFiles} files with several · direct{" "}
          {summary.outcomes.direct} · toc-relative{" "}
          {summary.outcomes["toc-relative"]} · path-end{" "}
          {summary.outcomes["path-end"]} · other-extension{" "}
          {summary.outcomes["other-extension"]} · descendant{" "}
          {summary.outcomes.descendant} · external dropped {summary.externals} ·{" "}
          <span className="text-rose-400">
            broken {summary.outcomes.broken}
          </span>{" "}
          (broken today {summary.brokenToday}) · unique rescues{" "}
          {summary.uniqueRescues.join(", ") || "none"} · rescues vs today{" "}
          {summary.rescuesVsToday.join(", ") || "none"} · conflicts{" "}
          {summary.conflicts} · min gap {summary.minGap ?? "—"}
        </p>
      )}
      {shown?.targets && (
        <ChapterTable
          targets={shown.targets}
          today={shown.today}
          offsets={shown.offsets}
        />
      )}
    </div>
  );
}

interface ChapterRow {
  index: number;
  entry: TocEntry;
  candidates: ReadonlyArray<Candidate>;
  resolution: TargetResolution;
  outcome: Outcome;
  anchorFound: boolean | null;
  offset: number | null;
  targets: ChapterTargets;
}

function ChapterTable({
  targets,
  today,
  offsets,
}: {
  targets: ChapterTargets;
  today: Array<TodayReading>;
  offsets: Array<number | null>;
}) {
  const kinds = outcomes(targets, today);
  const rows: Array<ChapterRow> = targets.entries.map((entry, index) => {
    const resolution = targets.resolutions[index] ?? { kind: "broken" };
    const candidates = targets.plan.candidates[index] ?? [];
    // Anchor found: of the winner when one wins, else of the first candidate
    // that reached a spine item.
    const reached = candidates.find((c) => c.spineHref !== null);
    const anchorFound =
      resolution.kind === "broken"
        ? reached && reached.anchor !== null
          ? candidateHolds(reached, targets.found)
          : null
        : resolution.anchor === null
          ? null
          : true;
    return {
      index,
      entry,
      candidates,
      resolution,
      outcome: kinds[index] ?? "broken",
      anchorFound,
      offset: offsets[index] ?? null,
      targets,
    };
  });
  return (
    <LabTable
      rows={rows}
      rowKey={(row) => String(row.index)}
      columns={COLUMNS}
      renderDetail={(row) => <Candidates row={row} />}
      minWidthClassName="min-w-[900px]"
    />
  );
}

const OUTCOME_CLASS: Record<Outcome, string> = {
  direct: "text-emerald-400",
  "toc-relative": "text-cyan-300",
  "path-end": "text-cyan-300",
  "other-extension": "text-cyan-300",
  descendant: "text-slate-300",
  broken: "font-semibold text-rose-400",
};

const COLUMNS: Array<LabColumn<ChapterRow>> = [
  {
    header: "#",
    className: "tabular-nums text-slate-500",
    cell: (row) => row.index,
  },
  {
    header: "label",
    className: "max-w-[320px] truncate text-slate-200",
    cell: (row) => (
      <span style={{ paddingLeft: `${row.entry.depth}em` }}>
        {row.outcome === "broken" && "✗ "}
        {row.entry.label}
      </span>
    ),
  },
  {
    header: "depth",
    className: "tabular-nums text-slate-500",
    cell: (row) => row.entry.depth,
  },
  {
    header: "target as written",
    className: "max-w-[260px] truncate text-slate-400",
    cell: (row) =>
      row.entry.target || <span className="text-slate-600">∅</span>,
  },
  {
    header: "winner",
    cell: (row) => (
      <span className={OUTCOME_CLASS[row.outcome]}>
        {row.outcome === "direct" && row.resolution.kind === "resolved"
          ? `direct (${row.resolution.candidate})`
          : row.outcome === "descendant" && row.resolution.kind === "descendant"
            ? `→ #${row.resolution.entry}`
            : row.outcome}
      </span>
    ),
  },
  {
    header: "anchor",
    cell: (row) =>
      row.anchorFound === null ? (
        <span className="text-slate-600">—</span>
      ) : row.anchorFound ? (
        <span className="text-emerald-400">✓</span>
      ) : (
        <span className="text-rose-400">✗</span>
      ),
  },
  {
    header: "lands in",
    className: "max-w-[260px] truncate text-slate-400",
    cell: (row) =>
      row.resolution.kind === "broken"
        ? ""
        : `${row.resolution.spineHref}${row.resolution.anchor === null ? "" : `#${row.resolution.anchor}`}`,
  },
  {
    header: "offset",
    className: "tabular-nums text-slate-500",
    cell: (row) => row.offset ?? "",
  },
];

function Candidates({ row }: { row: ChapterRow }) {
  if (row.candidates.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        No target of its own: goes to its first navigable descendant.
      </p>
    );
  }
  return (
    <table className="text-left text-xs">
      <thead>
        <tr className="text-slate-500">
          <th className="pr-3 font-medium">candidate</th>
          <th className="pr-3 font-medium">path</th>
          <th className="pr-3 font-medium">anchor</th>
          <th className="pr-3 font-medium">spine item</th>
          <th className="pr-3 font-medium">holds</th>
        </tr>
      </thead>
      <tbody>
        {row.candidates.map((candidate) => (
          <tr key={candidate.name}>
            <td className="pr-3 text-cyan-300">{candidate.name}</td>
            <td className="pr-3 text-slate-400">{candidate.path ?? "—"}</td>
            <td className="pr-3 text-slate-400">{candidate.anchor ?? "—"}</td>
            <td className="pr-3 text-slate-400">
              {candidate.spineHref ??
                (candidate.matches > 1
                  ? `${candidate.matches} matches, not unique`
                  : "none")}
            </td>
            <td className="pr-3">
              {candidateHolds(candidate, row.targets.found) ? (
                <span className="text-emerald-400">✓</span>
              ) : (
                <span className="text-rose-400">✗</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
