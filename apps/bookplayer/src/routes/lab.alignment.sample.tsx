/**
 * /lab/alignment/sample — one draw of matches to judge, one match at a time:
 * both texts, what each judge and the ruling say, and a link that opens it in
 * the player. Below it every match the filters let through. The draw, the match
 * and the filters are in the address. Read only: judges write files (align CLI
 * README), and the page shows them within seconds.
 */
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";

import { formatSteps, formatTimestamp } from "#/components/lab/format";
import {
  FilterButton,
  LabFilter,
  LabListHeader,
} from "#/components/lab/LabListHeader";
import { LabTable, numberColumn } from "#/components/lab/LabTable";
import {
  causesIn,
  causesOf,
  filterMatches,
  neighbors,
  numbered,
  parseSampleSearch,
  standingOf,
  standings,
} from "#/components/lab/sample-filter";
import { formatDuration } from "#/lib/browse";
import { useJudgedSample } from "#/lib/judged-sample-client";
import { playerVisit, visitTimeFor, visitTimeWithin } from "#/lib/player-visit";
import { stepBackground, stepUnderline } from "#/lib/step-display";
import type { ReactNode } from "react";
import type { Excerpt, Verdict } from "@prosodio/align/draw";
import type { LabColumn } from "#/components/lab/LabTable";
import type {
  NumberedMatch,
  SampleFilter,
  SampleSearch,
  Standing,
} from "#/components/lab/sample-filter";
import type { DrawSummary, JudgedSample } from "#/lib/judged-sample";

export const Route = createFileRoute("/lab/alignment/sample")({
  validateSearch: parseSampleSearch,
  component: SampleRoute,
});

function SampleRoute() {
  if (!import.meta.env.DEV) {
    return <p className="p-4 text-sm text-quiet">Alignment is dev-only.</p>;
  }
  return <SamplePage />;
}

/** Changes the address in place, so that the browser's back button leaves the
 * page instead of going through every match seen. */
type GoTo = (search: SampleSearch) => void;

function SamplePage() {
  // Again, because the router leaves in what `validateSearch` left out.
  const search = parseSampleSearch(Route.useSearch());
  const navigate = Route.useNavigate();
  const { sample, problem } = useJudgedSample(search.draw);
  const goTo: GoTo = (next) =>
    void navigate({ search: next, replace: true, resetScroll: false });

  return (
    <div className="p-4 text-xs text-quiet">
      {!sample && (
        <LabListHeader
          title="Judged sample"
          right={!problem && <span className="text-faint">Loading…</span>}
        />
      )}
      <div className="text-error">
        {[...(problem ? [problem] : []), ...(sample?.problems ?? [])].map(
          (text) => (
            <p key={text} className="mb-3 break-words">
              {text}
            </p>
          ),
        )}
      </div>
      {sample && !sample.draw && sample.draws.length === 0 && (
        <NoDraw root={sample.root} />
      )}
      {sample && !sample.draw && sample.draws.length > 0 && (
        <LabListHeader title="Judged sample">
          <DrawChoice
            draws={sample.draws}
            onChange={(name) => goTo({ draw: name })}
          />
        </LabListHeader>
      )}
      {sample?.draw && (
        <DrawReport
          sample={sample}
          draw={sample.draw}
          search={search}
          goTo={goTo}
        />
      )}
    </div>
  );
}

function NoDraw({ root }: { root: string }) {
  return (
    <>
      <LabListHeader title="Judged sample" right="no draw yet" />
      <p>
        Make one in <code>apps/align</code>:{" "}
        <code className="text-content">
          bun run align -r {root} --sample &lt;step&gt;
        </code>
      </p>
    </>
  );
}

// ONE DRAW

type Draw = NonNullable<JudgedSample["draw"]>;

function DrawReport({
  sample: { draws, audioSec },
  draw,
  search,
  goTo,
}: {
  sample: JudgedSample;
  draw: Draw;
  search: SampleSearch;
  goTo: GoTo;
}) {
  const matches = useMemo(() => numbered(draw.matches), [draw]);
  const { draw: drawAsked, match: numberAsked, ...filter } = search;
  const filtered = filterMatches(matches, filter);
  const asked =
    drawAsked === draw.name && numberAsked !== undefined
      ? matches[numberAsked - 1]
      : undefined;
  const current = asked ?? filtered[0] ?? matches[0];
  const number = current?.number;

  // The address names what is shown from the start: verdicts that come in
  // meanwhile can change which match is the first.
  const named = drawAsked === draw.name && numberAsked === number;
  useEffect(() => {
    if (!named) goTo({ ...search, draw: draw.name, match: number });
  });

  function setFilter(next: SampleFilter) {
    const shown = filterMatches(matches, next);
    const stays = shown.some((match) => match.number === number);
    goTo({
      ...next,
      draw: draw.name,
      match: stays ? number : (shown[0]?.number ?? number),
    });
  }

  return (
    <>
      <LabListHeader title="Judged sample" right={<DrawFacts draw={draw} />}>
        <DrawChoice
          draws={draws}
          current={draw}
          onChange={(name) => goTo({ ...filter, cause: undefined, draw: name })}
        />
      </LabListHeader>
      <Filters matches={matches} filter={filter} onChange={setFilter} />
      {current && (
        <CurrentMatch
          match={current}
          draw={draw}
          filtered={filtered}
          audioSec={audioSec[current.bookId]}
          onGo={(match) => goTo({ ...search, match })}
        />
      )}
      {filtered.length > 0 ? (
        <LabTable
          rows={filtered}
          rowKey={({ id }) => id}
          currentKey={current?.id}
          columns={columnsFor(draw, search)}
          minWidthClassName="min-w-[720px]"
        />
      ) : (
        <p className="text-faint">No such matches.</p>
      )}
    </>
  );
}

function DrawFacts({ draw }: { draw: Draw }) {
  const { judges, matches, date, steps } = draw;
  const ruled = matches.filter(({ ruling }) => ruling).length;
  return (
    <>
      {judges.map((judge) => (
        <span key={judge}>
          {judge} {matches.filter(({ verdicts }) => verdicts[judge]).length}
        </span>
      ))}
      <span>ruling {ruled}</span>
      <span>
        drawn {formatTimestamp(date)} · steps {formatSteps(steps)}
      </span>
    </>
  );
}

function DrawChoice({
  draws,
  current,
  onChange,
}: {
  draws: Array<DrawSummary>;
  current?: Draw;
  onChange: (name: string) => void;
}) {
  const steps = [...new Set(draws.map(({ step }) => step))];
  const ofStep = (step: number) => draws.filter((draw) => draw.step === step);
  /** The draw shown stays; another step opens its latest seed. */
  const opens = (step: number) =>
    ofStep(step).find(({ name }) => name === current?.name) ??
    ofStep(step).at(-1)!;
  const choose = (name: string) => {
    if (name !== current?.name) onChange(name);
  };
  return (
    <>
      <LabFilter
        value={String(current?.step)}
        onChange={(step) => choose(opens(Number(step)).name)}
        choices={steps.map((step) => ({
          value: String(step),
          label: `step ${step} ·`,
          count: opens(step).count,
        }))}
      />
      {current && (
        <LabFilter
          value={current.name}
          onChange={choose}
          choices={ofStep(current.step).map(({ name, seed, count }) => ({
            value: name,
            label: `seed ${seed} ·`,
            count,
          }))}
        />
      )}
    </>
  );
}

/** Each count is what a click would show, with the other filters as they are. */
function Filters({
  matches,
  filter,
  onChange,
}: {
  matches: Array<NumberedMatch>;
  filter: SampleFilter;
  onChange: (filter: SampleFilter) => void;
}) {
  const countWith = (change: SampleFilter) =>
    filterMatches(matches, { ...filter, ...change }).length;
  const { standing, disagree, cause } = filter;
  const causes = causesIn(matches);
  // One from the address that no verdict gives any more can still be put off.
  if (cause !== undefined && !causes.includes(cause)) causes.push(cause);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 tabular-nums">
      <LabFilter
        value={standing ?? "all"}
        onChange={(value) =>
          onChange({ ...filter, standing: value === "all" ? undefined : value })
        }
        choices={(["all", ...standings] as const).map(
          (value: "all" | Standing) => ({
            value,
            label: value,
            count: countWith({ standing: value === "all" ? undefined : value }),
          }),
        )}
      />
      <FilterButton
        on={!!disagree}
        onClick={() =>
          onChange({ ...filter, disagree: disagree ? undefined : true })
        }
      >
        judges disagree {countWith({ disagree: true })}
      </FilterButton>
      {causes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-faint">cause</span>
          {causes.map((name) => (
            <FilterButton
              key={name}
              on={name === cause}
              onClick={() =>
                onChange({
                  ...filter,
                  cause: name === cause ? undefined : name,
                })
              }
            >
              {name} {countWith({ cause: name })}
            </FilterButton>
          ))}
        </div>
      )}
    </div>
  );
}

// THE MATCH SHOWN

function CurrentMatch({
  match,
  draw,
  filtered,
  audioSec,
  onGo,
}: {
  match: NumberedMatch;
  draw: Draw;
  filtered: Array<NumberedMatch>;
  audioSec: number | null | undefined;
  onGo: (number: number) => void;
}) {
  const { number, bookId, gap } = match;
  const { previous, next } = neighbors(filtered, number);
  useArrowKeys(
    () => previous !== undefined && onGo(previous),
    () => next !== undefined && onGo(next),
  );
  const position = filtered.indexOf(match) + 1;
  return (
    <section className="mb-5 rounded bg-surface p-3">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 tabular-nums">
        <h2 className="text-base font-medium text-content">#{number}</h2>
        <GoButton label="previous" to={previous} onGo={onGo}>
          ←
        </GoButton>
        <GoButton label="next" to={next} onGo={onGo}>
          →
        </GoButton>
        <span className={position === 0 ? "text-warning" : ""}>
          {position === 0
            ? "not in this filter"
            : `${position} of ${filtered.length}`}
        </span>
        <OpenInPlayer match={match} audioSec={audioSec} />
        <span className="ml-auto select-all font-mono">{match.id}</span>
      </div>
      <Texts match={match} step={draw.step} />
      <Verdicts match={match} judges={draw.judges} />
      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 tabular-nums text-faint">
        <Link
          to="/lab/alignment/$bookId"
          params={{ bookId }}
          className="underline hover:text-content"
        >
          {match.base}
        </Link>
        <span>{formatDuration(match.timeSec)}</span>
        <span>
          <i
            className={`mr-1.5 inline-block size-2 ${stepBackground(draw.step)}`}
          />
          step {draw.step} in a gap of {gap.vttWords} transcript,{" "}
          {gap.epubWords} ebook words
        </span>
      </p>
    </section>
  );
}

function GoButton({
  label,
  to,
  onGo,
  children,
}: {
  label: string;
  to: number | undefined;
  onGo: (number: number) => void;
  children: string;
}) {
  return (
    <button
      type="button"
      aria-label={`${label} match`}
      title={`${label} (${children} key)`}
      disabled={to === undefined}
      onClick={() => to !== undefined && onGo(to)}
      className="rounded border border-border px-3 py-1 transition-colors hover:text-content disabled:text-faint"
    >
      {children}
    </button>
  );
}

/** ← and →, except with a modifier: ⌘← is the browser's back. */
function useArrowKeys(onLeft: () => void, onRight: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (event.key === "ArrowLeft") onLeft();
      else if (event.key === "ArrowRight") onRight();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}

/** At the first matched word. The player would open a time past the end of the
 * audio at the saved audio position instead, so there is no link to one. */
function OpenInPlayer({
  match: { bookId, timeSec },
  audioSec,
}: {
  match: NumberedMatch;
  audioSec: number | null | undefined;
}) {
  if (audioSec === undefined) {
    return <span className="text-warning">not in the library any more</span>;
  }
  if (visitTimeWithin(visitTimeFor(timeSec), audioSec) === undefined) {
    return <span className="text-warning">after the end of the audio</span>;
  }
  return (
    <Link {...playerVisit(bookId, timeSec)} className="text-content underline">
      open in player →
    </Link>
  );
}

/** Side by side, with the matched words on one line and the words around them
 * above and below it. */
function Texts({ match, step }: { match: NumberedMatch; step: number }) {
  const [transcript, ebook] = [match.vtt, match.epub].map(threeLines);
  const underline = stepUnderline(step);
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:gap-x-8">
      <span className="text-xs text-faint">transcript</span>
      <span className="text-xs text-faint">ebook</span>
      {(["before", "matched", "after"] as const).map((part) =>
        [transcript!, ebook!].map((lines, side) => (
          <p
            key={`${part} ${side}`}
            className={`min-w-0 break-words ${part === "before" ? "self-end" : ""}`}
          >
            {part === "matched" ? (
              <>
                {lines.opening}
                <b className={`font-medium text-content ${underline}`}>
                  {lines.matched}
                </b>
                {lines.closing}
              </>
            ) : (
              lines[part]
            )}
          </p>
        )),
      )}
    </div>
  );
}

/** Punctuation that touches the matched words stays on their line. */
function threeLines({ before, matched, after }: Excerpt) {
  const opening = /[^\p{L}\p{N}\s]*$/u.exec(before)![0];
  const closing = /^[^\p{L}\p{N}\s]*/u.exec(after)![0];
  return {
    before: before.slice(0, before.length - opening.length),
    opening,
    matched,
    closing,
    after: after.slice(closing.length),
  };
}

function Verdicts({
  match,
  judges,
}: {
  match: NumberedMatch;
  judges: Array<string>;
}) {
  const { verdicts, ruling } = match;
  return (
    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
      {judges.map((judge) => (
        <Said key={judge} by={judge}>
          {verdicts[judge] ? (
            <VerdictText verdict={verdicts[judge]} />
          ) : (
            <span className="text-faint">no verdict yet</span>
          )}
        </Said>
      ))}
      <Said by="ruling">
        {ruling ? <VerdictText verdict={ruling} /> : <NoRuling match={match} />}
      </Said>
    </dl>
  );
}

function Said({ by, children }: { by: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-faint">{by}</dt>
      <dd>{children}</dd>
    </>
  );
}

function NoRuling({ match }: { match: NumberedMatch }) {
  return standingOf(match) === "to rule" ? (
    <span className="text-warning">to rule</span>
  ) : (
    <span className="text-faint">—</span>
  );
}

function VerdictText({
  verdict: { verdict, cause, doubt },
}: {
  verdict: Verdict;
}) {
  return (
    <>
      <span className={verdictColor(verdict)}>{verdict}</span>
      {cause !== undefined && <span className="text-content"> · {cause}</span>}
      {doubt !== undefined && (
        <span>
          {" "}
          · <span className="text-warning">doubt:</span> {doubt}
        </span>
      )}
    </>
  );
}

function verdictColor(verdict: Verdict["verdict"]): string {
  return verdict === "right" ? "text-success" : "text-error";
}

// THE LIST

function columnsFor(
  draw: Draw,
  search: SampleSearch,
): Array<LabColumn<NumberedMatch>> {
  return [
    {
      header: "#",
      ...numberColumn,
      cell: ({ number }) => (
        <Link
          from={Route.fullPath}
          search={{ ...search, draw: draw.name, match: number }}
          replace
          className="text-content underline"
        >
          {number}
        </Link>
      ),
    },
    ...draw.judges.map((judge) => ({
      header: judge,
      cell: ({ verdicts }: NumberedMatch) => (
        <VerdictMark verdict={verdicts[judge]} />
      ),
    })),
    {
      header: "ruling",
      cell: (match) =>
        match.ruling ? (
          <VerdictMark verdict={match.ruling} />
        ) : (
          <NoRuling match={match} />
        ),
    },
    {
      header: "transcript",
      className: "max-w-[220px] truncate text-content",
      cell: ({ vtt }) => vtt.matched,
    },
    {
      header: "cause",
      className: "max-w-[200px] truncate",
      cell: (match) => causesOf(match).join(" / "),
    },
    {
      header: "book",
      className: "max-w-[260px] truncate",
      cell: ({ base }) => base,
    },
    {
      header: "time",
      ...numberColumn,
      cell: ({ timeSec }) => formatDuration(timeSec),
    },
  ];
}

function VerdictMark({ verdict }: { verdict: Verdict | undefined }) {
  if (!verdict) return <span className="text-faint">—</span>;
  return (
    <>
      <span className={verdictColor(verdict.verdict)}>{verdict.verdict}</span>
      {verdict.doubt !== undefined && (
        <span className="text-warning" title={verdict.doubt}>
          {" "}
          ?
        </span>
      )}
    </>
  );
}
