import { z } from "zod";
import { matchingStepSchema } from "./artifact.ts";

/**
 * What is kept of a draw: the matches, and what each judge and Daniel said of
 * them. A match never holds a verdict: those are in files of their own, one per
 * judge (draw-files.ts), and `withVerdicts` puts them together for reading.
 */

/** Raised when a draw written before a change must not be read any more. */
export const DRAW_VERSION = 1;

// THE MATCHES

/** One side's words, as they were written. Put together, they read on. */
const excerptSchema = z.strictObject({
  before: z.string(),
  matched: z.string(),
  after: z.string(),
});

const count = z.number().int().nonnegative();

export const drawnMatchSchema = z.strictObject({
  id: z.string(),
  /** The library's book id. */
  bookId: z.string(),
  base: z.string(),
  /** When the first matched word is heard, in seconds into the audiobook. */
  timeSec: z.number().nonnegative(),
  /** Words on each side of the gap the step found it in. */
  gap: z.strictObject({ vttWords: count, epubWords: count }),
  vtt: excerptSchema,
  epub: excerptSchema,
});

export const drawSchema = z.strictObject({
  version: z.literal(DRAW_VERSION),
  root: z.string(),
  date: z.iso.datetime(),
  /** The steps the books were aligned with. */
  steps: z.array(matchingStepSchema),
  /** The step the matches come from, from 1. */
  step: z.number().int().positive(),
  seed: count,
  /** English books, and their spans of this step: what was drawn from. */
  books: count,
  spans: count,
  matches: z.array(drawnMatchSchema),
});

export type DrawnMatch = z.infer<typeof drawnMatchSchema>;
export type Draw = z.infer<typeof drawSchema>;
export type Excerpt = z.infer<typeof excerptSchema>;

// WHAT WAS SAID OF THEM

/** Was the narrator reading that ebook word at that moment? */
const answer = z.enum(["right", "wrong"]);
/** A few words, the same ones for the same cause, so they can be counted. */
const cause = z.string().trim().min(1);

export const verdictSchema = z
  .strictObject({
    verdict: answer,
    cause: cause.optional(),
    /** Why the judge isn't sure, if so. */
    doubt: z.string().trim().min(1).optional(),
  })
  .refine((given) => given.verdict === "right" || given.cause !== undefined, {
    message: "a wrong match needs a cause",
  });

/** One judge's file, or Daniel's rulings: by the id of the match. */
export const verdictsSchema = z.record(z.string(), verdictSchema);

export type Verdict = z.infer<typeof verdictSchema>;

export type JudgedMatch = DrawnMatch & {
  /** By judge; a judge who hasn't given one yet is missing. */
  verdicts: Record<string, Verdict>;
  /** Daniel's, which settles it. */
  ruling?: Verdict;
};

export type JudgedDraw = Omit<Draw, "matches"> & {
  /** Everyone who handed in verdicts, by name. */
  judges: string[];
  /** Files that don't follow the format; nothing they say is in the matches. */
  invalid: { file: string; problem: string }[];
  matches: JudgedMatch[];
};

export function withVerdicts(
  draw: Draw,
  verdicts: Record<string, Record<string, Verdict>>,
  rulings: Record<string, Verdict>,
): Omit<JudgedDraw, "invalid"> {
  const judges = Object.keys(verdicts).sort();
  return {
    ...draw,
    judges,
    matches: draw.matches.map((match) => {
      const ruling = rulings[match.id];
      return {
        ...match,
        verdicts: Object.fromEntries(
          judges.flatMap((judge) => {
            const verdict = verdicts[judge]![match.id];
            return verdict ? [[judge, verdict]] : [];
          }),
        ),
        ...(ruling && { ruling }),
      };
    }),
  };
}
