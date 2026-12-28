/**
 * /lab/alignment — the last full run over every book: how many books reach each
 * VTT coverage, how big the gaps are, and one row per book with what each
 * matching step adds, linking to its alignment page. "Run all" starts a new
 * run on the server.
 */
import { Link, createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import {
  booksByVttCoverage,
  gapSizes,
  longGapSeconds,
  matchedWords,
  sumBooks,
  vttCoverage,
  vttCoverageBars,
} from "@prosodio/align/evaluation";
import {
  formatCount,
  formatPercent,
  formatSteps,
  formatThousands,
  formatTimestamp,
} from "#/components/lab/format";
import { Histogram } from "#/components/lab/Histogram";
import { LabFilter, LabListHeader } from "#/components/lab/LabListHeader";
import { LabTable } from "#/components/lab/LabTable";
import { stepBackground } from "#/components/lab/step-colors";
import { useAlignmentRun } from "#/lib/alignment-run-client";
import type { BookCounts, RunResults } from "@prosodio/align/evaluation";
import type { LabColumn } from "#/components/lab/LabTable";
import type { AlignmentRunView } from "#/lib/alignment-run-client";

export const Route = createFileRoute("/lab/alignment/")({
  component: AlignmentRoute,
});

function AlignmentRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-quiet">Alignment is dev-only.</p>;
  }
  return <AlignmentPage />;
}

type Language = "english" | "all";

function AlignmentPage() {
  const view = useAlignmentRun();
  const [language, setLanguage] = useState<Language>("english");
  const { results } = view;
  const all = results?.books ?? [];
  const english = all.filter((book) => book.english);
  const books = language === "english" ? english : all;

  return (
    <div className="p-4">
      <LabListHeader title="Alignment" right={<LastRun view={view} />}>
        {results && (
          <LabFilter
            value={language}
            onChange={setLanguage}
            choices={[
              { value: "english", label: "English", count: english.length },
              { value: "all", label: "all", count: all.length },
            ]}
          />
        )}
      </LabListHeader>
      <RunNotes view={view} />
      {results && books.length === 0 && (
        <p className="text-xs text-faint">No English books.</p>
      )}
      {results && books.length > 0 && (
        <>
          <Histograms books={books} />
          <BookTable results={results} books={books} language={language} />
        </>
      )}
    </div>
  );
}

// THE RUN

function LastRun({ view }: { view: AlignmentRunView }) {
  const { status, results, resultsError, problem, start } = view;
  const run = status?.run;
  // What was last heard says nothing once the server stops answering.
  const running = run?.status === "running" && !problem;
  const steps = results && formatSteps(results.steps);
  const shipped = status && formatSteps(status.shippedSteps);
  return (
    <>
      {results && (
        <span>
          last run {formatTimestamp(results.date)} · steps {steps}
        </span>
      )}
      {steps && shipped && steps !== shipped && (
        <span className="text-warning">not the shipped steps {shipped}</span>
      )}
      {results === null && <span>no full run yet</span>}
      {results === undefined && !resultsError && !problem && (
        <span className="text-faint">Loading…</span>
      )}
      {running && (
        <span className="text-faint">goes on if you close this page</span>
      )}
      <button
        type="button"
        onClick={start}
        disabled={!status || running || !!problem || status.books === 0}
        className="rounded border border-border px-2 py-0.5 transition-colors hover:text-content disabled:text-faint"
      >
        {running
          ? `Running ${run.done} of ${run.total}`
          : `Run all ${status?.books ?? ""}`}
      </button>
    </>
  );
}

/** What went wrong, if anything. A run that doesn't complete saves nothing. */
function RunNotes({ view }: { view: AlignmentRunView }) {
  const { status, resultsError, problem, startProblem, interruptedAt } = view;
  const run = status?.run;
  return (
    <div className="text-xs text-error">
      {problem && (
        <p className="mb-3">
          {problem} Asking again. If the server stopped, so did a run.
        </p>
      )}
      {startProblem && <p className="mb-3">Not started. {startProblem}</p>}
      {resultsError !== undefined && <p className="mb-3">{resultsError}</p>}
      {interruptedAt !== undefined && (
        <p className="mb-3">
          The run of {formatTimestamp(interruptedAt)} didn’t complete, and the
          server has restarted since. It saved nothing.
        </p>
      )}
      {run?.status === "failed" && (
        <p className="mb-3 max-h-40 overflow-y-auto whitespace-pre-wrap">
          The run of {formatTimestamp(run.startedAt)} failed. It saved nothing.{" "}
          {run.error}
        </p>
      )}
    </div>
  );
}

// HISTOGRAMS

/** The matcher ran only these before the later steps were added. */
const EARLIER_STEPS = 2;

function Histograms({ books }: { books: Array<BookCounts> }) {
  const { words, steps } = sumBooks(books);
  const moments = [
    ...(steps.length > EARLIER_STEPS
      ? [{ done: EARLIER_STEPS, books: "bg-bar-before", gaps: "bg-bar-before" }]
      : []),
    { done: steps.length, books: "bg-bar-books", gaps: "bg-unmatched" },
  ].map((moment) => ({
    ...moment,
    label: `after step ${moment.done}`,
    counts: { words, steps: steps.slice(0, moment.done) },
  }));
  return (
    <div className="mb-5 grid grid-cols-1 gap-x-8 gap-y-5 xl:grid-cols-2">
      <Histogram
        title="Number of books at each VTT coverage"
        labels={vttCoverageBars}
        series={moments.map(({ done, label, counts, books: color }) => ({
          label,
          total: formatPercent(vttCoverage(counts), 2),
          color,
          values: booksByVttCoverage(books, done),
        }))}
      />
      <Histogram
        title="Words not matched, by size of gap in words"
        labels={gapSizes.map((size) => size.label)}
        format={formatThousands}
        series={moments.map(({ label, counts, gaps: color }) => ({
          label,
          total: formatCount(words - matchedWords(counts)),
          color,
          values: counts.steps.at(-1)?.unmatchedByGapSize ?? [],
        }))}
      />
    </div>
  );
}

// TABLE

/** A book, or the total of those shown, which has no page of its own. */
interface Row extends Pick<
  BookCounts,
  "words" | "steps" | "secondsInLongGaps"
> {
  name: string;
  id?: string;
  english: boolean;
}

function BookTable({
  results,
  books,
  language,
}: {
  results: RunResults;
  books: RunResults["books"];
  language: Language;
}) {
  const rows = books.map((book): Row => ({ ...book, name: book.base }));
  const total: Row = {
    ...sumBooks(books),
    name: `${books.length} ${language === "english" ? "English " : ""}books`,
    english: true,
  };
  return (
    <LabTable
      rows={rows}
      totalRow={total}
      rowKey={(row) => row.id ?? row.name}
      columns={columnsFor(results.steps.length)}
      sortedBy="VTT coverage"
      minWidthClassName="min-w-[640px]"
    />
  );
}

function columnsFor(stepCount: number): Array<LabColumn<Row>> {
  const number = { alignRight: true, className: "tabular-nums text-quiet" };
  return [
    {
      header: "book",
      className: "max-sm:max-w-[150px] sm:max-w-[340px] sm:truncate",
      sortValue: (row) => row.name,
      cell: (row) => <BookName row={row} />,
    },
    ...Array.from({ length: stepCount }, (_, i) => ({
      ...number,
      header: `step ${i + 1}`,
      sortValue: (row: Row) => share(row, row.steps[i]!.wordsGained),
      cell: (row: Row) => {
        const points = share(row, row.steps[i]!.wordsGained);
        if (points === null) return "—";
        return `${i === 0 ? "" : "+"}${(points * 100).toFixed(1)}`;
      },
    })),
    {
      alignRight: true,
      header: "VTT coverage",
      className: "tabular-nums text-content",
      sortValue: (row) => share(row, matchedWords(row)),
      cell: (row) => (row.words > 0 ? formatPercent(vttCoverage(row)) : "—"),
    },
    {
      header: "red = not matched",
      className: "w-[26%] min-w-[90px]",
      sortValue: (row) => share(row, row.words - matchedWords(row)),
      cell: (row) => row.words > 0 && <StepsBar row={row} />,
    },
    {
      ...number,
      header: `gaps over ${longGapSeconds} s`,
      sortValue: (row) => (row.words > 0 ? row.secondsInLongGaps : null),
      cell: (row) => (row.words > 0 ? duration(row) : "—"),
    },
  ];
}

/** null for a book without words, which has no coverage. */
function share({ words }: Row, part: number): number | null {
  return words > 0 ? part / words : null;
}

function BookName({ row }: { row: Row }) {
  if (row.id === undefined) {
    return <span className="text-content">{row.name}</span>;
  }
  return (
    <>
      {!row.english && (
        <span className="mr-1.5 rounded bg-raised px-1 text-[10px] text-quiet">
          not English
        </span>
      )}
      <Link
        to="/lab/alignment/$bookId"
        params={{ bookId: row.id }}
        title={row.name}
        className="text-quiet underline hover:text-content"
      >
        {row.name}
      </Link>
    </>
  );
}

/** What each step matched, as parts of the book's words; the rest is red. */
function StepsBar({ row }: { row: Row }) {
  return (
    <div className="flex h-2 bg-unmatched">
      {row.steps.map(({ wordsGained }, i) => (
        <i
          key={i}
          className={stepBackground(i)}
          style={{ width: `${(wordsGained / row.words) * 100}%` }}
        />
      ))}
    </div>
  );
}

/** Books always in minutes, so the column compares; a large total in hours. */
function duration({ id, secondsInLongGaps }: Row): string {
  const hours = secondsInLongGaps / 3600;
  return id === undefined && hours >= 10
    ? `${hours.toFixed(1)} h`
    : `${formatCount(Math.round(hours * 60))} min`;
}
