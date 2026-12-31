/**
 * /lab/alignment/$bookId — one book's alignment, computed by the server on
 * every visit: where in the audio words aren't matched, how big the gaps are,
 * what each step added, and the places themselves, with links into the player.
 * Clicking a bar of what is still not matched lists its gaps. Its counts are
 * the evaluation's, as in a full run, so on the same files and steps they equal
 * the book's row on the list page.
 */

import type { AlignmentArtifact } from "@prosodio/align/browser";
import {
  countBook,
  gapSizes,
  longGapSeconds,
  matchedWords,
  sum,
  vttCoverage,
  wordsOverTime,
} from "@prosodio/align/evaluation";
import type { AudioBar, BookCounts } from "@prosodio/align/evaluation";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { hourLabels, secondsPerAudioBar } from "#/components/lab/audio-axis";
import { evaluatedArtifact } from "#/components/lab/evaluated-artifact";
import {
  formatCount,
  formatMinutes,
  formatPercent,
} from "#/components/lab/format";
import { GapSizeHistogram } from "#/components/lab/GapSizeHistogram";
import { Histogram } from "#/components/lab/Histogram";
import { LabBookHeader } from "#/components/lab/LabBookHeader";
import { FilterButton } from "#/components/lab/LabListHeader";
import { LabTable, numberColumn } from "#/components/lab/LabTable";
import type { LabColumn } from "#/components/lab/LabTable";
import { PlaceList } from "#/components/lab/PlaceList";
import type { PlaceRow } from "#/components/lab/PlaceList";
import {
  gapsInAudioBar,
  gapsOfSize,
  placeText,
  placeTime,
  placeVisitTime,
  placesOf,
} from "#/components/lab/places";
import type { Place } from "#/components/lab/places";
import { EARLIER_STEPS } from "#/components/lab/step-moments";
import {
  fetchComputedArtifact,
  prepareAlignment,
} from "#/lib/alignment-client";
import type { PreparedAlignment } from "#/lib/alignment-client";
import { formatDuration } from "#/lib/browse";
import { stepBackground, stepRunsIn } from "#/lib/step-display";
import { useAsked } from "#/lib/use-asked";
import { fetchBook } from "#/server/library";

export const Route = createFileRoute("/lab/alignment/$bookId")({
  component: AlignmentBookRoute,
});

function AlignmentBookRoute() {
  const { bookId } = Route.useParams();
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-quiet">Alignment is dev-only.</p>;
  }
  return (
    <div className="p-4">
      <LabBookHeader bookId={bookId} />
      {/* Another book starts from nothing, filters included. */}
      <AlignmentBook key={bookId} bookId={bookId} />
    </div>
  );
}

function AlignmentBook({ bookId }: { bookId: string }) {
  const state = useComputedAlignment(bookId);
  const audioSec = useAudioSec(bookId);
  switch (state.status) {
    case "loading":
      return <p className="text-xs text-faint">Computing alignment…</p>;
    case "unavailable":
      return (
        <p className="text-xs text-faint">
          No alignment for this book (needs both EPUB and transcript).
        </p>
      );
    case "error":
      return <p className="text-xs text-error">Failed: {state.message}</p>;
    case "ready":
      return (
        <BookReport
          bookId={bookId}
          prepared={state.prepared}
          audioSec={audioSec}
        />
      );
  }
}

type AlignmentState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "error"; message: string }
  | { status: "ready"; prepared: PreparedAlignment };

function useComputedAlignment(bookId: string): AlignmentState {
  const [state, setState] = useState<AlignmentState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ status: "loading" });
    fetchComputedArtifact(bookId, signal)
      .then((result) => {
        if (signal.aborted) return;
        setState(
          result.status === "ready"
            ? { status: "ready", prepared: prepareAlignment(result.artifact) }
            : result,
        );
      })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        setState({
          status: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      });
    return () => controller.abort();
  }, [bookId]);
  return state;
}

const ASK_AGAIN_MS = 5000;

/** The audio's length, asked for until the library has read it; null until
 * then. Only while the page is looked at: some audio can't be read. */
function useAudioSec(bookId: string): number | null {
  const [audioSec, setAudioSec] = useState<number | null>(null);
  const [asked] = useAsked();
  useEffect(() => {
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      if (document.hidden) return;
      const book = await fetchBook({ data: bookId }).catch(() => null);
      if (ended) return;
      const length = book?.durationSec ?? null;
      setAudioSec(length);
      if (length === null) timer = setTimeout(() => void ask(), ASK_AGAIN_MS);
    };
    void ask();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [bookId, asked]);
  return audioSec;
}

// THE REPORT

type Kind = number | "gaps";

/** A clicked bar: which stretch of audio, or which size of gap. */
type ClickedBar = { by: "time" | "size"; index: number };

interface PlaceFilter {
  kinds: ReadonlySet<Kind>;
  /** While a bar is on, the list shows its gaps and nothing else. */
  bar: ClickedBar | null;
}

function BookReport({
  bookId,
  prepared,
  audioSec,
}: {
  bookId: string;
  prepared: PreparedAlignment;
  audioSec: number | null;
}) {
  const { metrics, steps } = prepared.artifact.match;
  const book = useMemo(() => measure(prepared), [prepared]);
  // Opens with what the later steps added, and what is left.
  const [filter, setFilter] = useState<PlaceFilter>(() => ({
    kinds: new Set<Kind>([
      ...steps.slice(EARLIER_STEPS).map(({ step }) => step),
      "gaps",
    ]),
    bar: null,
  }));
  const { bar } = filter;

  const placesRef = useRef<HTMLElement>(null);
  // Once its gaps are listed: before that, the list has another height.
  useEffect(() => {
    if (bar) placesRef.current?.scrollIntoView({ block: "nearest" });
  }, [bar]);

  function clickBar(clicked: ClickedBar) {
    const again = bar?.by === clicked.by && bar.index === clicked.index;
    setFilter({ ...filter, bar: again ? null : clicked });
  }

  return (
    <div className="flex flex-col gap-y-5">
      <Totals counts={book.counts} metrics={metrics} />
      <WhereHistogram
        bars={book.audioBars}
        secondsPerBar={book.secondsPerBar}
        steps={steps}
        selected={bar?.by === "time" ? bar.index : undefined}
        onSelect={(index) => clickBar({ by: "time", index })}
      />
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 xl:grid-cols-2">
        <GapSizeHistogram
          counts={book.counts}
          selected={bar?.by === "size" ? bar.index : undefined}
          onSelect={(index) => clickBar({ by: "size", index })}
        />
        <LabTable
          rows={steps}
          rowKey={(row) => String(row.step)}
          columns={STEP_COLUMNS}
          minWidthClassName="min-w-[480px]"
        />
      </div>
      <section ref={placesRef}>
        <Places
          bookId={bookId}
          prepared={prepared}
          audioSec={audioSec}
          book={book}
          filter={filter}
          onFilter={setFilter}
        />
      </section>
      <section>
        <h2 className="mb-1 text-xs font-medium text-content">
          Ebook sections
        </h2>
        <LabTable
          rows={metrics.spines}
          rowKey={(row) => String(row.spineIndex)}
          columns={SECTION_COLUMNS}
          minWidthClassName="min-w-[640px]"
        />
      </section>
    </div>
  );
}

/** Everything the page counts, once per alignment. */
interface MeasuredBook {
  counts: BookCounts;
  secondsPerBar: number;
  audioBars: Array<AudioBar>;
  places: Array<Place>;
}

function measure(prepared: PreparedAlignment): MeasuredBook {
  const { match, vtt } = prepared.artifact;
  const alignment = evaluatedArtifact(prepared);
  const secondsPerBar = secondsPerAudioBar(vtt.cues.endSec.at(-1) ?? 0);
  return {
    counts: countBook(alignment),
    secondsPerBar,
    audioBars: wordsOverTime(alignment, secondsPerBar),
    places: placesOf(match),
  };
}

function Totals({
  counts,
  metrics,
}: {
  counts: BookCounts;
  metrics: AlignmentArtifact["match"]["metrics"];
}) {
  const matched = matchedWords(counts);
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums text-quiet">
      <span className="text-content">
        VTT coverage {formatPercent(vttCoverage(counts))}
      </span>
      <span>
        {formatCount(matched)} of {formatCount(counts.words)} words
      </span>
      <span>{formatCount(counts.words - matched)} not matched</span>
      <span>
        gaps over {longGapSeconds} s: {formatMinutes(counts.secondsInLongGaps)}
      </span>
      <span>
        ebook coverage {formatPercent(metrics.epubCoverage)} of{" "}
        {formatCount(metrics.epubTokens)} words
      </span>
      <span>{formatCount(metrics.spanCount)} spans</span>
      <span>{formatCount(metrics.gapCount)} gaps</span>
      {!counts.english && <span>not English</span>}
    </p>
  );
}

// WHERE

type StepRecord = AlignmentArtifact["match"]["steps"][number];

function WhereHistogram({
  bars,
  secondsPerBar,
  steps,
  selected,
  onSelect,
}: {
  bars: ReadonlyArray<AudioBar>;
  secondsPerBar: number;
  steps: ReadonlyArray<StepRecord>;
  selected: number | undefined;
  onSelect: (bar: number) => void;
}) {
  const parts = [
    {
      label: "still not matched",
      color: "bg-unmatched",
      wordsIn: (bar: AudioBar) => bar.unmatched,
      selected,
      onSelect,
    },
    ...steps.slice(EARLIER_STEPS).map(({ step }, i) => ({
      label: `found by step ${step}`,
      color: stepBackground(step),
      wordsIn: (bar: AudioBar) => bar.foundByStep[EARLIER_STEPS + i]!,
    })),
  ];
  return (
    <Histogram
      title={`Words not matched, per ${secondsPerBar / 60} minutes of audio`}
      labels={hourLabels(bars.length, secondsPerBar)}
      format={(share) => formatPercent(share, 0)}
      stacked={{
        axis: [0, 0.25, 0.5, 0.75, 1],
        describe: (index) => {
          const bar = bars[index]!;
          const found = parts.map(
            ({ label, wordsIn }) => `${label} ${formatCount(wordsIn(bar))}`,
          );
          return `${barTimes(index, secondsPerBar)}: ${formatCount(bar.words)} words, ${found.join(", ")}`;
        },
      }}
      series={parts.map(({ wordsIn, ...part }) => ({
        ...part,
        total: formatCount(sum(bars.map(wordsIn))),
        values: bars.map((bar) =>
          bar.words > 0 ? wordsIn(bar) / bar.words : 0,
        ),
      }))}
    />
  );
}

function barTimes(bar: number, secondsPerBar: number): string {
  const [from, to] = [bar, bar + 1].map((n) =>
    formatDuration(n * secondsPerBar),
  );
  return `${from}–${to}`;
}

// PLACES

function Places({
  bookId,
  prepared,
  audioSec,
  book,
  filter,
  onFilter,
}: {
  bookId: string;
  prepared: PreparedAlignment;
  audioSec: number | null;
  book: MeasuredBook;
  filter: PlaceFilter;
  onFilter: (filter: PlaceFilter) => void;
}) {
  const { kinds, bar } = filter;
  const { places, secondsPerBar } = book;
  const listed = useMemo(() => {
    if (!bar) return places.filter((place) => kinds.has(kindOf(place)));
    return bar.by === "size"
      ? gapsOfSize(places, bar.index)
      : gapsInAudioBar(places, prepared, bar.index, secondsPerBar);
  }, [places, kinds, bar, prepared, secondsPerBar]);
  const counts = useMemo(() => {
    const byKind = new Map<Kind, number>();
    for (const place of places) {
      byKind.set(kindOf(place), (byKind.get(kindOf(place)) ?? 0) + 1);
    }
    return byKind;
  }, [places]);

  const all: Array<Kind> = [
    ...prepared.artifact.match.steps.map(({ step }) => step),
    "gaps",
  ];
  // With a bar on, none of these are: clicking one starts from there.
  const on: ReadonlySet<Kind> = bar ? new Set() : kinds;
  function toggle(kind: Kind) {
    const next = new Set(on);
    if (!next.delete(kind)) next.add(kind);
    onFilter({ kinds: next, bar: null });
  }

  function rowAt(index: number): PlaceRow {
    const place = listed[index]!;
    return {
      bookId,
      timeSec: placeTime(place, prepared),
      visitSec: placeVisitTime(place, prepared, audioSec),
      step: place.step,
      words: place.vttEnd - place.vttStart,
      ebookWords: place.step === null ? place.epubEnd - place.epubStart : 0,
      text: placeText(place, prepared),
    };
  }

  const shown = bar ? `${bar.by} ${bar.index}` : [...kinds].join(" ");
  return (
    <>
      <div className="mb-1 flex flex-wrap items-center gap-x-1 gap-y-2 text-xs tabular-nums text-quiet">
        <h2 className="mr-2 font-medium text-content">
          Places {formatCount(listed.length)}
        </h2>
        {all.map((kind) => (
          <FilterButton
            key={kind}
            on={on.has(kind)}
            onClick={() => toggle(kind)}
          >
            {kind === "gaps" ? kind : `step ${kind}`} ·{" "}
            {formatCount(counts.get(kind) ?? 0)}
          </FilterButton>
        ))}
        {bar && (
          <FilterButton on onClick={() => onFilter({ kinds, bar: null })}>
            {bar.by === "size"
              ? `gaps of ${gapSizes[bar.index]!.label} ${bar.index === 0 ? "word" : "words"}`
              : `gaps in ${barTimes(bar.index, secondsPerBar)}`}{" "}
            ✕
          </FilterButton>
        )}
      </div>
      <PlaceList
        key={shown}
        count={listed.length}
        audioSec={audioSec}
        rowAt={rowAt}
      />
    </>
  );
}

function kindOf({ step }: Place): Kind {
  return step ?? "gaps";
}

// TABLES

const STEP_COLUMNS: Array<LabColumn<StepRecord>> = [
  {
    header: "step",
    className: "tabular-nums text-content",
    cell: ({ step }) => (
      <>
        <i className={`mr-1.5 inline-block size-2 ${stepBackground(step)}`} />
        {step}
      </>
    ),
  },
  {
    header: "phrase",
    className: "tabular-nums text-quiet",
    cell: (row) => `${row.phraseLength} words`,
  },
  { header: "runs in", className: "tabular-nums text-quiet", cell: stepRunsIn },
  { ...numberColumn, header: "spans", cell: (row) => formatCount(row.spans) },
  {
    ...numberColumn,
    header: "words gained",
    cell: (row) => formatCount(row.wordsGained),
  },
  {
    alignRight: true,
    header: "VTT coverage after",
    className: "tabular-nums text-content",
    cell: (row) => formatPercent(row.vttCoverage),
  },
];

type SectionRow = AlignmentArtifact["match"]["metrics"]["spines"][number];

const SECTION_COLUMNS: Array<LabColumn<SectionRow>> = [
  {
    header: "index",
    className: "tabular-nums text-faint",
    cell: (row) => row.spineIndex,
  },
  {
    header: "href",
    className: "max-w-[360px] truncate font-mono text-quiet",
    cell: (row) => row.spineHref,
  },
  { ...numberColumn, header: "words", cell: (row) => formatCount(row.tokens) },
  {
    ...numberColumn,
    header: "matched",
    cell: (row) => formatCount(row.matchedTokens),
  },
  {
    ...numberColumn,
    header: "ebook coverage",
    cell: (row) => formatPercent(row.matchRatio),
  },
  {
    ...numberColumn,
    header: "spans",
    cell: (row) => formatCount(row.anchorSpans),
  },
  { header: "flags", cell: (row) => <SectionFlag section={row} /> },
];

function SectionFlag({ section }: { section: SectionRow }) {
  if (section.zeroMatch) {
    return (
      <span className="rounded bg-error-tint px-1.5 py-0.5 text-[10px] font-medium text-error">
        zero
      </span>
    );
  }
  if (section.lowMatch) {
    return (
      <span className="rounded bg-warning-tint px-1.5 py-0.5 text-[10px] font-medium text-warning">
        low
      </span>
    );
  }
  return <span className="text-faint">—</span>;
}
