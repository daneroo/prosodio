import { describe, expect, test } from "bun:test";

import {
  FOLLOW_MODE_SEEK_NOTICE,
  resolveGesture,
  resolveLinkLocate,
  selectView,
} from "#/lib/player-rules";
import type {
  AlignmentStatus,
  Effect,
  GestureInput,
  TranscriptView,
} from "#/lib/player-rules";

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

describe("selectView", () => {
  const stored: Array<TranscriptView> = ["alignment", "cues"];
  const statuses: Array<AlignmentStatus> = [
    "loading",
    "ready",
    "error",
    "unavailable",
  ];
  const combos = stored.flatMap((choice) =>
    [true, false].flatMap((hasEpub) =>
      statuses.map((alignment): [TranscriptView, boolean, AlignmentStatus] => [
        choice,
        hasEpub,
        alignment,
      ]),
    ),
  );

  test.each(combos)(
    "stored %s, hasEpub %p, alignment %s",
    (choice, hasEpub, alignment) => {
      const possible = hasEpub && alignment === "ready";
      expect(selectView({ stored: choice, hasEpub, alignment })).toEqual({
        view: possible ? choice : "cues",
        toggle: possible,
      });
    },
  );

  test("covers every combination", () => {
    expect(combos).toHaveLength(16);
  });

  test("the alignment view shows only with an EPUB and a ready alignment", () => {
    expect(
      selectView({ stored: "alignment", hasEpub: true, alignment: "ready" }),
    ).toEqual({ view: "alignment", toggle: true });
    expect(
      selectView({ stored: "alignment", hasEpub: true, alignment: "loading" }),
    ).toEqual({ view: "cues", toggle: false });
    expect(
      selectView({ stored: "alignment", hasEpub: false, alignment: "ready" }),
    ).toEqual({ view: "cues", toggle: false });
  });

  test("the listener's cues view choice wins when both views are possible", () => {
    expect(
      selectView({ stored: "cues", hasEpub: true, alignment: "ready" }),
    ).toEqual({ view: "cues", toggle: true });
  });
});

describe("resolveLinkLocate", () => {
  test.each([
    ["linked, page visible", true, true, [show]],
    ["linked, page hidden", true, false, [nothing]],
    ["unlinked, page visible", false, true, [nothing]],
    ["unlinked, page hidden", false, false, [nothing]],
  ] as Array<[string, boolean, boolean, Array<Effect>]>)(
    "%s",
    (_name, linked, pageVisible, effects) => {
      expect(resolveLinkLocate({ linked, pageVisible })).toEqual(effects);
    },
  );

  test("a minute hidden then back is one locate, not a backlog", () => {
    // An active word change every ~third of a second while hidden, then the
    // page becomes visible: PlayerView asks the rule at each of them.
    const hiddenWordChanges = Array.from({ length: 180 }, () =>
      resolveLinkLocate({ linked: true, pageVisible: false }),
    );
    const becameVisible = resolveLinkLocate({
      linked: true,
      pageVisible: true,
    });
    const locates = [...hiddenWordChanges, becameVisible].filter((effects) =>
      effects.some((effect) => effect.kind === "show-in-ebook"),
    );
    expect(locates).toHaveLength(1);
  });
});
