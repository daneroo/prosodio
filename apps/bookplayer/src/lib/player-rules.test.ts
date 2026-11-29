import { describe, expect, test } from "bun:test";

import { FOLLOW_MODE_SEEK_NOTICE, resolveGesture } from "#/lib/player-rules";
import type { Effect, GestureInput } from "#/lib/player-rules";

const seek: Effect = { kind: "seek" };
const show: Effect = { kind: "show-in-ebook" };
const unlink: Effect = { kind: "unlink" };
const link: Effect = { kind: "link" };
const nothing: Effect = { kind: "nothing" };
const notice: Effect = { kind: "notice", message: FOLLOW_MODE_SEEK_NOTICE };

const cases: Array<[string, GestureInput, Array<Effect>]> = [
  [
    "row, alignment view, local mode",
    {
      gesture: "row-click",
      mode: "local-mode",
      view: "alignment",
      wordMatched: true,
    },
    [seek],
  ],
  [
    "row, alignment view, follow mode",
    {
      gesture: "row-click",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: true,
    },
    [show, unlink],
  ],
  [
    "row without a matched word, alignment view, follow mode",
    {
      gesture: "row-click",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: false,
    },
    [nothing],
  ],
  [
    "matched word, alignment view, local mode",
    {
      gesture: "word-click",
      mode: "local-mode",
      view: "alignment",
      wordMatched: true,
    },
    [seek, show],
  ],
  [
    "unmatched word, alignment view, local mode",
    {
      gesture: "word-click",
      mode: "local-mode",
      view: "alignment",
      wordMatched: false,
    },
    [seek],
  ],
  [
    "matched word, alignment view, follow mode",
    {
      gesture: "word-click",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: true,
    },
    [show, unlink],
  ],
  [
    "unmatched word, alignment view, follow mode",
    {
      gesture: "word-click",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: false,
    },
    [nothing],
  ],
  [
    "row, cues view, local mode",
    {
      gesture: "row-click",
      mode: "local-mode",
      view: "cues",
      wordMatched: false,
    },
    [seek],
  ],
  [
    "word, cues view, local mode",
    {
      gesture: "word-click",
      mode: "local-mode",
      view: "cues",
      wordMatched: false,
    },
    [seek],
  ],
  [
    "row, cues view, follow mode",
    {
      gesture: "row-click",
      mode: "follow-mode",
      view: "cues",
      wordMatched: false,
    },
    [nothing],
  ],
  [
    "word, cues view, follow mode",
    {
      gesture: "word-click",
      mode: "follow-mode",
      view: "cues",
      wordMatched: false,
    },
    [nothing],
  ],
  [
    "double-click in the ebook, local mode",
    {
      gesture: "ebook-double-click",
      mode: "local-mode",
      view: "alignment",
      wordMatched: true,
    },
    [seek],
  ],
  [
    "double-click in the ebook, follow mode",
    {
      gesture: "ebook-double-click",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: true,
    },
    [notice],
  ],
  [
    "chapters / pager / search, local mode",
    {
      gesture: "ebook-navigate",
      mode: "local-mode",
      view: "alignment",
      wordMatched: false,
    },
    [unlink],
  ],
  [
    "chapters / pager / search, follow mode",
    {
      gesture: "ebook-navigate",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: false,
    },
    [unlink],
  ],
  [
    "link toggle, local mode",
    {
      gesture: "relink",
      mode: "local-mode",
      view: "alignment",
      wordMatched: true,
    },
    [link, show],
  ],
  [
    "link toggle, follow mode",
    {
      gesture: "relink",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: true,
    },
    [link, show],
  ],
];

describe("resolveGesture", () => {
  test.each(cases)("%s", (_name, input, effects) => {
    expect(resolveGesture(input)).toEqual(effects);
  });
});
