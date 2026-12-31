import { describe, expect, test } from "bun:test";

import type { AlignmentArtifact } from "@prosodio/align/browser";

import { tokenInfoAt } from "./token-info.ts";

// One cue "foo bar": token 0 = "foo" (matched to EPUB token 7), token 1 =
// "bar" (unmatched). Only the columns tokenInfoAt reads are real.
const prepared = {
  artifact: {
    vtt: {
      cues: { startSec: [10], endSec: [12], text: ["foo bar"] },
      tokens: { cueIndex: [0, 0], charStart: [0, 4], charEnd: [3, 7] },
    },
  } as unknown as AlignmentArtifact,
  epubSeq: [7, -1],
};

describe("tokenInfoAt", () => {
  test("a matched token carries its EPUB token and raw text", () => {
    expect(tokenInfoAt(prepared, 0)).toEqual({
      vttSeq: 0,
      epubSeq: 7,
      raw: "foo",
    });
  });

  test("an unmatched token has no EPUB token", () => {
    expect(tokenInfoAt(prepared, 1)).toEqual({
      vttSeq: 1,
      epubSeq: null,
      raw: "bar",
    });
  });

  test("a seq out of range is unmatched with empty text", () => {
    expect(tokenInfoAt(prepared, 5)).toEqual({
      vttSeq: 5,
      epubSeq: null,
      raw: "",
    });
  });
});
