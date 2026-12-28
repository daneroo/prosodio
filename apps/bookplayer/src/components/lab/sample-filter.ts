/**
 * How the sample page sorts out a draw's matches: where the judging of each one
 * stands, the filters, and the match shown. The draw, the match and the filters
 * are in the page's address, so a reload or coming back from the player shows
 * the same. Pure: no React.
 */
import type { JudgedMatch } from "@prosodio/align/draw";

export interface NumberedMatch extends JudgedMatch {
  /** From 1, in the draw's order: the short name for it. */
  number: number;
}

export function numbered(
  matches: ReadonlyArray<JudgedMatch>,
): Array<NumberedMatch> {
  return matches.map((match, i) => ({ ...match, number: i + 1 }));
}

// WHERE THE JUDGING STANDS

/** Each match is in exactly one. Until two judges have answered, nothing is
 * settled; "to rule" is what then needs Daniel. */
export const standings = [
  "to rule",
  "right",
  "wrong",
  "one verdict",
  "no verdict",
] as const;

export type Standing = (typeof standings)[number];

export function standingOf(match: JudgedMatch): Standing {
  if (match.ruling) return match.ruling.verdict;
  const given = Object.values(match.verdicts);
  if (given.length === 0) return "no verdict";
  if (given.length === 1) return "one verdict";
  const doubted = given.some(({ doubt }) => doubt !== undefined);
  return doubted || judgesDisagree(match) ? "to rule" : given[0]!.verdict;
}

/** Whatever the ruling says since. */
export function judgesDisagree({ verdicts }: JudgedMatch): boolean {
  return new Set(Object.values(verdicts).map((v) => v.verdict)).size > 1;
}

/** Why it is wrong: by the ruling if there is one, else by each judge who says
 * so. Two judges can give two causes. */
export function causesOf({ verdicts, ruling }: JudgedMatch): Array<string> {
  const deciding = ruling ? [ruling] : Object.values(verdicts);
  return [
    ...new Set(
      deciding.flatMap(({ verdict, cause }) =>
        verdict === "wrong" && cause !== undefined ? [cause] : [],
      ),
    ),
  ];
}

/** Every cause in the draw, the most frequent first. */
export function causesIn(matches: ReadonlyArray<JudgedMatch>): Array<string> {
  const counts = new Map<string, number>();
  for (const cause of matches.flatMap(causesOf)) {
    counts.set(cause, (counts.get(cause) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a, n], [b, m]) => m - n || a.localeCompare(b))
    .map(([cause]) => cause);
}

// FILTERS

export interface SampleFilter {
  standing?: Standing;
  /** Only where the judges disagree. */
  disagree?: true;
  cause?: string;
}

export function filterMatches<TMatch extends JudgedMatch>(
  matches: ReadonlyArray<TMatch>,
  { standing, disagree, cause }: SampleFilter,
): Array<TMatch> {
  return matches.filter(
    (match) =>
      (standing === undefined || standingOf(match) === standing) &&
      (!disagree || judgesDisagree(match)) &&
      (cause === undefined || causesOf(match).includes(cause)),
  );
}

// THE MATCH SHOWN

/** The nearest ones on either side of it that the filter lets through, whether
 * or not it does so itself: a new verdict can take it out of the filter. */
export function neighbors(
  filtered: ReadonlyArray<NumberedMatch>,
  number: number,
): { previous?: number; next?: number } {
  return {
    previous: filtered.filter((match) => match.number < number).at(-1)?.number,
    next: filtered.find((match) => match.number > number)?.number,
  };
}

// THE ADDRESS

export interface SampleSearch extends SampleFilter {
  draw?: string;
  match?: number;
}

/** Leaves out whatever isn't valid. */
export function parseSampleSearch(raw: Record<string, unknown>): SampleSearch {
  const { draw, match, standing, disagree, cause } = raw;
  return {
    ...(isText(draw) && { draw }),
    ...(Number.isInteger(match) &&
      (match as number) > 0 && { match: match as number }),
    ...(standings.includes(standing as Standing) && {
      standing: standing as Standing,
    }),
    ...(disagree === true && { disagree }),
    ...(isText(cause) && { cause }),
  };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}
