import { describe, expect, test } from "bun:test";
import { alignBook, alignTexts, readTexts } from "./align-book.ts";
import { config } from "./config.ts";
import type { MatchingStep, WordRanges } from "./contracts.ts";
import { aliceEpubBytes, fixturePaths } from "./fixture-paths.ts";

// End to end on the committed public triplet (VTT + EPUB; no m4b needed).
// Deliberately a hard case: the LibriVox narration reads the full Gutenberg
// #11 text while the committed EPUB is the abridged illustrated #19033
// retelling — coverage is partial by construction, correctness is not.
const vttText = await Bun.file(fixturePaths.aliceVtt).text();
const epubBytes = await aliceEpubBytes();

describe("alignBook on Alice with the shipped steps", async () => {
  const result = await alignBook(vttText, epubBytes);

  test("records the shipped steps, each finding spans, none refused", () => {
    expect(result.steps).toMatchObject([...config.steps]);
    for (const record of result.steps) {
      expect(record.spans).toBeGreaterThan(0);
      expect(record.spans).toBe(
        result.spans.filter((s) => s.step === record.step).length,
      );
    }
    expect(result.warnings.filter((w) => w.includes("rejected"))).toEqual([]);
  });

  test("words gained add up; the last step's VTT coverage is the book's", () => {
    const gained = result.steps.reduce((n, r) => n + r.wordsGained, 0);
    expect(gained).toBe(result.metrics.vttMatchedTokens);
    expect(result.steps.at(-1)!.vttCoverage).toBe(result.metrics.vttCoverage);
  });

  test("all spans are in bounds, ordered, and non-overlapping in both texts", () => {
    let vttAt = 0;
    let epubAt = 0;
    for (const span of result.spans) {
      expect(span.vttStart).toBeGreaterThanOrEqual(vttAt);
      expect(span.epubStart).toBeGreaterThanOrEqual(epubAt);
      expect(span.vttEnd).toBeGreaterThan(span.vttStart);
      expect(span.epubEnd).toBeGreaterThan(span.epubStart);
      vttAt = span.vttEnd;
      epubAt = span.epubEnd;
    }
    expect(vttAt).toBeLessThanOrEqual(result.vtt.words.length);
    expect(epubAt).toBeLessThanOrEqual(result.epub.tokens.length);
  });

  test("every span is an exact normalized-word match", () => {
    for (const span of result.spans) {
      const vttSlice = result.vtt.words
        .slice(span.vttStart, span.vttEnd)
        .map((w) => w.norm);
      const epubSlice = result.epub.tokens
        .slice(span.epubStart, span.epubEnd)
        .map((t) => t.norm);
      expect(vttSlice).toEqual(epubSlice);
    }
  });

  test("gaps tile the streams around the spans", () => {
    const covered =
      result.spans.reduce((n, s) => n + (s.vttEnd - s.vttStart), 0) +
      result.gaps.reduce((n, g) => n + (g.vttEnd - g.vttStart), 0);
    expect(covered).toBe(result.vtt.words.length);
  });

  test("metrics report the raw vector without silent exclusions", () => {
    const m = result.metrics;
    expect(m.vttTokens).toBe(result.vtt.words.length);
    expect(m.epubTokens).toBe(result.epub.tokens.length);
    expect(m.spanCount).toBe(result.spans.length);
    expect(m.vttCoverage).toBeGreaterThan(0);
    expect(m.vttCoverage).toBeLessThanOrEqual(1);
    expect(m.epubCoverage).toBeGreaterThan(0);
    expect(m.epubCoverage).toBeLessThanOrEqual(1);
    // Every spine doc is reported, including the one-token image wrappers.
    expect(m.spines.length).toBe(result.epub.spineDocs.length);
    expect(m.anchorDensity.length).toBeGreaterThan(0);
  });

  test("repeated runs are deterministic", async () => {
    expect(await alignBook(vttText, epubBytes)).toEqual(result);
  });

  test("each step keeps the earlier spans and adds only in gaps within its limit", async () => {
    const texts = await readTexts(vttText, epubBytes);
    for (const [index, { gapLimit = Infinity }] of config.steps.entries()) {
      const earlier = alignTexts(texts, config.steps.slice(0, index));
      expect(result.spans.filter((s) => s.step <= index)).toEqual(
        earlier.spans,
      );
      const searched = earlier.gaps.filter(
        (g) =>
          Math.max(g.vttEnd - g.vttStart, g.epubEnd - g.epubStart) <= gapLimit,
      );
      const added = result.spans.filter((s) => s.step === index + 1);
      expect(
        added.filter((span) => !searched.some((gap) => inside(span, gap))),
      ).toEqual([]);
    }
  });
});

function inside(span: WordRanges, gap: WordRanges): boolean {
  return (
    span.vttStart >= gap.vttStart &&
    span.vttEnd <= gap.vttEnd &&
    span.epubStart >= gap.epubStart &&
    span.epubEnd <= gap.epubEnd
  );
}

describe("alignBook with the caller's steps", () => {
  test("records those steps, not the shipped ones", async () => {
    const steps: MatchingStep[] = [
      { phraseLength: 7 },
      { phraseLength: 5, gapLimit: 80 },
    ];
    const result = await alignBook(vttText, epubBytes, { steps });
    expect(
      result.steps.map(({ phraseLength, gapLimit }) => ({
        phraseLength,
        gapLimit,
      })),
    ).toEqual([
      { phraseLength: 7, gapLimit: undefined },
      { phraseLength: 5, gapLimit: 80 },
    ]);
  });

  test("an empty list matches nothing", async () => {
    const result = await alignBook(vttText, epubBytes, { steps: [] });
    expect([result.spans, result.steps]).toEqual([[], []]);
    expect(result.metrics.vttCoverage).toBe(0);
  });
});
