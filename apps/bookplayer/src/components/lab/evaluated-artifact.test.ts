import { expect, test } from "bun:test";
import { join } from "node:path";

import { alignBook, buildAlignmentArtifact } from "@prosodio/align";
import { countBook } from "@prosodio/align/evaluation";

import { prepareAlignment } from "#/lib/alignment-client";

import { evaluatedArtifact } from "./evaluated-artifact.ts";

const ALICE = "Lewis Carroll - Alices Adventures in Wonderland";
const epubBytes = await Bun.file(
  join(
    import.meta.dir,
    "../../../../../fixtures/audiobooks",
    ALICE,
    `${ALICE}.epub`,
  ),
).arrayBuffer();

/** Seconds in long gaps as a full run counts them and as the book page does,
 * with one gap from `start` to `end`. */
async function secondsOnBothSides(start: string, end: string) {
  const vtt = `WEBVTT

00:00:01.000 --> ${start}
Alice was beginning to get very tired of sitting by her sister

${start} --> ${end}
zzyzx

${end} --> 00:03:00.000
on the bank and of having nothing to do
`;
  const alignment = await alignBook(vtt, epubBytes);
  const artifact = buildAlignmentArtifact(alignment, {
    root: "fixtures",
    base: ALICE,
  });
  const page = evaluatedArtifact(prepareAlignment(artifact));
  return [alignment, page].map((side) => countBook(side).secondsInLongGaps);
}

// Parsed and subtracted, these two gaps of 5.000 s give 5.000000000000014 and
// 5.000000000000007 in a full run, and 5 and 4.999999999999993 on the page.
test.each([
  ["00:01:11.966", "00:01:16.966"],
  ["00:01:03.198", "00:01:08.198"],
])("a gap of exactly five seconds is long nowhere (%s)", async (from, to) => {
  expect(await secondsOnBothSides(from, to)).toEqual([0, 0]);
});

test("a millisecond more is long on both sides", async () => {
  const [run, page] = await secondsOnBothSides("00:01:11.966", "00:01:16.967");
  expect(run).toBeCloseTo(5.001, 6);
  expect(page).toBeCloseTo(5.001, 6);
});
