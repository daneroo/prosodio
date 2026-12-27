import { config } from "./config.ts";
import type {
  MatchedSpan,
  MatchingStep,
  ResidualGap,
  StepRecord,
} from "./contracts.ts";
import { extractEpub, type EpubExtraction } from "./epub-extract.ts";
import { matchWords } from "./matcher.ts";
import { computeMetrics, type AlignmentMetrics } from "./metrics.ts";
import type { RejectedSpan } from "./reconcile.ts";
import { buildVttSequence, type VttSequence } from "./vtt-sequence.ts";

/**
 * The per-book pipeline: transcript and EPUB to words, words through the
 * matcher, then metrics. Deterministic by construction (no wall-clock values
 * enter the result).
 */

export interface BookAlignment {
  vtt: VttSequence;
  epub: EpubExtraction;
  spans: MatchedSpan[];
  gaps: ResidualGap[];
  /** One record per matching step, with the settings it was run with. */
  steps: StepRecord[];
  metrics: AlignmentMetrics;
  warnings: string[];
}

export interface AlignOptions {
  /** Matching steps to run instead of the shipped ones (config.steps). */
  steps?: readonly MatchingStep[];
  /** Override the config extraction baseline (the linear="no" comparison). */
  includeNonLinearSpineItems?: boolean;
}

export async function alignBook(
  vttText: string,
  epubBytes: ArrayBuffer,
  options: AlignOptions = {},
): Promise<BookAlignment> {
  const texts = await readTexts(vttText, epubBytes, options);
  return alignTexts(texts, options.steps);
}

/** Both sides of a book as words, before any matching. */
export type BookTexts = Pick<BookAlignment, "vtt" | "epub">;

/** The slower half: reading once is enough to run several lists of steps. */
export async function readTexts(
  vttText: string,
  epubBytes: ArrayBuffer,
  options: Pick<AlignOptions, "includeNonLinearSpineItems"> = {},
): Promise<BookTexts> {
  const vtt = buildVttSequence(vttText);
  const epub = await extractEpub(epubBytes, {
    ...config.extraction,
    includeNonLinearSpineItems:
      options.includeNonLinearSpineItems ??
      config.extraction.includeNonLinearSpineItems,
  });
  return { vtt, epub };
}

export function alignTexts(
  { vtt, epub }: BookTexts,
  stepList: readonly MatchingStep[] = config.steps,
): BookAlignment {
  const { spans, gaps, steps, rejected } = matchWords(
    vtt.words.map((w) => w.norm),
    epub.tokens.map((t) => t.norm),
    stepList,
  );
  const warnings = [
    ...vtt.warnings,
    ...epub.warnings,
    ...rejected.map(rejectionWarning),
  ];
  const metrics = computeMetrics(vtt, epub, spans, gaps, config.metrics);
  metrics.warnings.push(...warnings);

  return { vtt, epub, spans, gaps, steps, metrics, warnings };
}

function rejectionWarning({ span, reason }: RejectedSpan): string {
  return `reconciliation rejected step ${span.step} span vtt[${span.vttStart},${span.vttEnd}): ${reason}`;
}
