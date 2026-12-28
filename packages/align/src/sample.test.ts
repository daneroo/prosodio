import { describe, expect, test } from "bun:test";
import { alignBook } from "./align-book.ts";
import { aliceEpubBytes, fixturePaths } from "./fixture-paths.ts";
import { normalizeText } from "./normalize.ts";
import { contextWords, drawFromBook, mergeDraws } from "./sample.ts";

const alignment = await alignBook(
  await Bun.file(fixturePaths.aliceVtt).text(),
  await aliceEpubBytes(),
);
const alice = { id: "alice", base: "Alice" };
const norms = (text: string) => normalizeText(text).tokens.map((t) => t.norm);
const everything = { seed: 1, count: 1_000_000 };

describe("a match drawn from Alice", () => {
  const vttNorms = alignment.vtt.words.map((w) => w.norm);
  const epubNorms = alignment.epub.tokens.map((t) => t.norm);

  for (const { step, spans } of alignment.steps) {
    test(`step ${step}: both texts are the words at its span, with those around`, () => {
      const { matches } = drawFromBook(alice, alignment, {
        ...everything,
        step,
      });
      expect(matches.length).toBe(spans);
      const byStart = new Map(
        matches.map((match) => [Number(match.id.split("-")[1]), match]),
      );
      for (const span of alignment.spans.filter((s) => s.step === step)) {
        const match = byStart.get(span.vttStart)!;
        const sides = [
          [match.vtt, vttNorms, span.vttStart, span.vttEnd],
          [match.epub, epubNorms, span.epubStart, span.epubEnd],
        ] as const;
        for (const [text, all, start, end] of sides) {
          expect(norms(text.matched)).toEqual(all.slice(start, end));
          expect(norms(text.before)).toEqual(
            all.slice(Math.max(0, start - contextWords), start),
          );
          expect(norms(text.after)).toEqual(all.slice(end, end + contextWords));
        }
        expect(match.timeSec).toBe(alignment.vtt.words[span.vttStart]!.timeSec);
        expect(match.gap.vttWords).toBeGreaterThanOrEqual(
          span.vttEnd - span.vttStart,
        );
      }
    });
  }

  test("the texts read as written, on one line", () => {
    const { matches } = drawFromBook(alice, alignment, {
      ...everything,
      step: 1,
    });
    const plain = (text: string) => text.replace(/\s+/g, " ");
    const written = plain(
      alignment.epub.spineDocs.map((doc) => doc.visibleText).join(" "),
    );
    for (const { epub } of matches) {
      expect(written).toContain(epub.before + epub.matched + epub.after);
    }
  });

  test("the gap is the one its step was working in", () => {
    for (const { step, gapLimit = Infinity } of alignment.steps.slice(1)) {
      const { matches } = drawFromBook(alice, alignment, {
        ...everything,
        step,
      });
      for (const { gap } of matches) {
        expect(Math.max(gap.vttWords, gap.epubWords)).toBeLessThanOrEqual(
          gapLimit,
        );
      }
    }
  });

  test("a book that isn't English takes no part", () => {
    const provenance = { ...alignment.vtt.provenance!, model: "small" };
    const other = { ...alignment, vtt: { ...alignment.vtt, provenance } };
    expect(drawFromBook(alice, other, { ...everything, step: 1 })).toEqual({
      english: false,
      spans: 0,
      matches: [],
    });
  });
});

describe("drawing", () => {
  // The same book under several names stands for several books.
  const draw = (seed: number, count: number, ids = ["a", "b", "c"]) => {
    const settings = { step: 1, seed, count };
    return mergeDraws(
      ids.map((id) => drawFromBook({ id, base: id }, alignment, settings)),
      settings,
    ).map((match) => match.id);
  };

  test("the same seed gives the same draw, whatever order the books come in", () => {
    expect(draw(7, 12)).toHaveLength(12);
    expect(new Set(draw(7, 12)).size).toBe(12);
    expect(draw(7, 12, ["c", "a", "b"])).toEqual(draw(7, 12));
  });

  test("another seed gives another draw", () => {
    expect(draw(8, 12)).not.toEqual(draw(7, 12));
  });

  test("a larger draw starts with the smaller one", () => {
    expect(draw(7, 20).slice(0, 5)).toEqual(draw(7, 5));
  });

  test("every span is drawn about equally often", () => {
    // 300 spans, 30 drawn each time: 10% each. Over 2000 seeds a span is
    // drawn 200 times, give or take 13; five times that is out of the question.
    const population = Array.from({ length: 300 }, (_, i) => ({
      id: `book${i % 3}-${100 + i}-${106 + i}-${200 + i}`,
    })) as Parameters<typeof mergeDraws>[0][number]["matches"];
    const times = new Map(population.map(({ id }) => [id, 0]));
    for (let seed = 1; seed <= 2000; seed++) {
      const part = { english: true, spans: 300, matches: population };
      for (const { id } of mergeDraws([part], { seed, count: 30 })) {
        times.set(id, times.get(id)! + 1);
      }
    }
    const lowestAndHighest = [...times.values()].sort((a, b) => a - b);
    expect(lowestAndHighest[0]).toBeGreaterThan(200 - 67);
    expect(lowestAndHighest.at(-1)).toBeLessThan(200 + 67);
  });
});
