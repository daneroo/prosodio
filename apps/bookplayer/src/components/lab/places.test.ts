import { describe, expect, test } from "bun:test";

import type { AlignmentArtifact } from "@prosodio/align/browser";
import { countBook, gapSizes, wordsOverTime } from "@prosodio/align/evaluation";

import { prepareAlignment } from "#/lib/alignment-client";
import type { PreparedAlignment } from "#/lib/alignment-client";
import { playerVisit } from "#/lib/player-visit";

import { evaluatedArtifact } from "./evaluated-artifact.ts";
import {
  gapsInAudioBar,
  gapsOfSize,
  placeText,
  placeTime,
  placeVisitTime,
  placesOf,
} from "./places.ts";

/** `[step, vttStart, epubStart, width]` */
type SpanSpec = [number, number, number, number];

/**
 * A made-up book: a cue of ten words (w0 to w9, …) every ten seconds, so one
 * word a second. `epubWords` follow the last span's side.
 */
function book(
  words: number,
  epubWords: number,
  specs: Array<SpanSpec>,
  cueSec = 10,
): PreparedAlignment {
  const spans = specs.map(([step, vttStart, epubStart, width]) => ({
    step,
    vttStart,
    vttEnd: vttStart + width,
    epubStart,
    epubEnd: epubStart + width,
  }));
  const gaps: AlignmentArtifact["match"]["gaps"] = [];
  let at = { vttEnd: 0, epubEnd: 0 };
  const end = { vttStart: words, vttEnd: 0, epubStart: epubWords, epubEnd: 0 };
  for (const span of [...spans, end]) {
    if (span.vttStart > at.vttEnd || span.epubStart > at.epubEnd) {
      gaps.push({
        vttStart: at.vttEnd,
        vttEnd: span.vttStart,
        epubStart: at.epubEnd,
        epubEnd: span.epubStart,
      });
    }
    at = span;
  }
  const cues = Array.from({ length: Math.ceil(words / 10) }, (_, cue) =>
    Array.from(
      { length: Math.min(10, words - cue * 10) },
      (_word, i) => `w${cue * 10 + i}`,
    ),
  );
  const token = cues.flatMap((cue, cueIndex) =>
    cue.map((word, i) => {
      const charStart = cue.slice(0, i).join(" ").length + (i > 0 ? 1 : 0);
      return { cueIndex, charStart, charEnd: charStart + word.length };
    }),
  );
  return prepareAlignment({
    source: { vttTiming: "interpolated", vttProvenance: { model: "tiny.en" } },
    match: {
      spans,
      gaps,
      steps: [...new Set(specs.map(([step]) => step))]
        .sort((a, b) => a - b)
        .map((step) => ({
          step,
          wordsGained: specs
            .filter((spec) => spec[0] === step)
            .reduce((n, spec) => n + spec[3], 0),
        })),
    },
    vtt: {
      cues: {
        startSec: cues.map((_, i) => i * cueSec),
        endSec: cues.map((_, i) => (i + 1) * cueSec),
        text: cues.map((cue) => `${cue.join(" ")}.`),
      },
      tokens: {
        cueIndex: token.map((t) => t.cueIndex),
        charStart: token.map((t) => t.charStart),
        charEnd: token.map((t) => t.charEnd),
      },
    },
    epub: { tokens: { spineIndex: new Array<number>(epubWords).fill(0) } },
  } as unknown as AlignmentArtifact);
}

/** Gaps: 0 to 3 at the start, 14 ebook words before 12, 16 to 26, 36 to 40. */
const sample = book(40, 70, [
  [1, 3, 5, 9],
  [2, 12, 28, 4],
  [1, 26, 40, 10],
]);
const places = placesOf(sample.artifact.match);
const brief = (list: typeof places) =>
  list.map(({ step, vttStart, vttEnd }) => [step, vttStart, vttEnd]);

test("places are every span and gap, in the order they are heard", () => {
  expect(brief(places)).toEqual([
    [null, 0, 3],
    [1, 3, 12],
    [null, 12, 12],
    [2, 12, 16],
    [null, 16, 26],
    [1, 26, 36],
    [null, 36, 40],
  ]);
});

describe("a bar lists exactly its gaps", () => {
  test("by size: their words add up to the bar", () => {
    const bars = countBook(evaluatedArtifact(sample)).steps.at(
      -1,
    )!.unmatchedByGapSize;
    const listed = gapSizes.map((_, size) => gapsOfSize(places, size));
    expect(
      listed.map((gaps) =>
        gaps.reduce((n, gap) => n + gap.vttEnd - gap.vttStart, 0),
      ),
    ).toEqual(bars);
    expect(brief(listed.flat())).toEqual([
      [null, 0, 3],
      [null, 36, 40],
      [null, 16, 26],
    ]);
  });

  test("by time: a gap is in every bar it has a word in", () => {
    const over = wordsOverTime(evaluatedArtifact(sample), 10);
    const listed = over.map((_, bar) =>
      gapsInAudioBar(places, sample, bar, 10),
    );
    expect(listed.map(brief)).toEqual([
      [[null, 0, 3]],
      [[null, 16, 26]],
      [[null, 16, 26]],
      [[null, 36, 40]],
    ]);
    expect(over.map((bar) => bar.unmatched)).toEqual([3, 4, 6, 4]);
  });
});

describe("the player opens a place on a matched word", () => {
  const opensAt = (index: number) => placeVisitTime(places[index]!, sample, 40);

  test("a match on its first word", () => {
    expect(opensAt(1)).toBe(3);
    expect(opensAt(3)).toBe(12);
  });

  test("a gap on the last matched word before it", () => {
    expect(opensAt(4)).toBe(15);
    expect(opensAt(6)).toBe(35);
  });

  test("so does one with only ebook words", () => {
    expect(opensAt(2)).toBe(11);
  });

  test("a gap at the start of the book on the first one after it", () => {
    expect(opensAt(0)).toBe(3);
  });

  test("not on a word too short to be the active one", () => {
    // A word every 1 ms: the link opens 10 to 20 words later.
    const fast = book(40, 40, [[1, 0, 0, 25]], 0.01);
    const gap = placesOf(fast.artifact.match).at(-1)!;
    const word = Math.round(placeVisitTime(gap, fast, 1) * 1000);
    expect(word).toBeLessThan(25 - 9);
  });

  test("past the end of the audio: on the last one that can be heard", () => {
    const span = places[5]!;
    expect(placeVisitTime(span, sample, 26.5)).toBe(26);
    expect(placeVisitTime(span, sample, 26)).toBe(15);
    expect(placeVisitTime(places[6]!, sample, 30)).toBe(29);
  });

  test("nothing matched: at the place itself", () => {
    const none = book(10, 10, []);
    expect(placeVisitTime(placesOf(none.artifact.match)[0]!, none, 10)).toBe(0);
  });

  test("nothing that can be heard: no link", () => {
    // One cue of ten unmatched words, from 9.995 to the end at 10.
    const none = book(10, 10, [], 0.005);
    const last = {
      ...none,
      tokenStart: none.tokenStart.map((sec) => 9.995 + sec),
      tokenEnd: none.tokenEnd.map((sec) => 9.995 + sec),
    };
    const place = placesOf(last.artifact.match)[0]!;
    const sec = placeVisitTime(place, last, 10);
    expect(sec).toBe(9.995);
    expect(playerVisit("abc", sec, 10)).toBeNull();
  });
});

test("the time of a place is its first word's, or the end of the book", () => {
  expect(places.map((place) => placeTime(place, sample))).toEqual([
    0, 3, 12, 12, 16, 26, 36,
  ]);
  const ebookAtEnd = book(10, 30, [[1, 0, 0, 10]]);
  const last = placesOf(ebookAtEnd.artifact.match).at(-1)!;
  expect(placeTime(last, ebookAtEnd)).toBe(10);
});

describe("the words of a place", () => {
  test("with some around them", () => {
    expect(placeText(places[3]!, sample)).toEqual({
      before: "w7 w8 w9. w10 w11 ",
      matched: "w12 w13 w14 w15",
      after: " w16 w17 w18 w19. w20",
    });
  });

  test("a long one by its start and its end", () => {
    const long = book(40, 5, [[1, 0, 0, 5]]);
    const { matched } = placeText(placesOf(long.artifact.match)[1]!, long);
    expect(matched).toStartWith("w5 w6 ");
    expect(matched).toContain("w14 … w30");
    expect(matched).toEndWith("w38 w39");
  });
});
