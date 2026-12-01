import { describe, expect, test } from "bun:test";

import {
  DEAD_LINK_NOTICE,
  FOLLOW_MODE_LINK_NOTICE,
  FOLLOW_MODE_SEEK_NOTICE,
  ebookNavigationEnabled,
  resolveEbookNavigation,
  resolveArrowKey,
  resolveGesture,
  resolveLinkLocate,
  selectView,
  showsLinkToggle,
} from "#/lib/player-rules";
import type {
  AlignmentStatus,
  ArrowKeyAction,
  ArrowKeyInput,
  EbookNavigation,
  Effect,
  GestureInput,
  LinkLocateInput,
  PlayerMode,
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
    [nothing],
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
    [nothing],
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
    "link toggle, follow mode (hidden)",
    {
      gesture: "relink",
      mode: "follow-mode",
      view: "alignment",
      wordMatched: true,
    },
    [nothing],
  ],
];

describe("resolveGesture", () => {
  test.each(cases)("%s", (_name, input, effects) => {
    expect(resolveGesture(input)).toEqual(effects);
  });

  test("follow mode: no transcript click shows anything in the ebook or unlinks", () => {
    for (const gesture of ["row-click", "word-click"] as const) {
      for (const view of ["alignment", "cues"] as const) {
        for (const wordMatched of [true, false]) {
          expect(
            resolveGesture({ gesture, mode: "follow-mode", view, wordMatched }),
          ).toEqual([nothing]);
        }
      }
    }
  });
});

describe("showsLinkToggle", () => {
  test("shown in local mode, hidden in follow mode", () => {
    expect(showsLinkToggle("local-mode")).toBe(true);
    expect(showsLinkToggle("follow-mode")).toBe(false);
  });
});

describe("resolveEbookNavigation", () => {
  const navigate: Effect = { kind: "navigate-ebook" };
  const unlinking: Array<EbookNavigation> = [
    "page-turn",
    "chapter-pick",
    "chapter-step",
    "search-result",
    "text-link",
  ];
  const modes: Array<PlayerMode> = ["local-mode", "follow-mode"];
  const resolve = (
    navigation: EbookNavigation,
    mode: PlayerMode,
    hasDestination: boolean,
  ) => resolveEbookNavigation({ navigation, mode, hasDestination });

  test.each(unlinking)(
    "%s, local mode: unlinks, then navigates",
    (navigation) => {
      expect(resolve(navigation, "local-mode", true)).toEqual([
        unlink,
        navigate,
      ]);
    },
  );

  test("search mini-pager step, local mode: keeps the link", () => {
    expect(resolve("search-step", "local-mode", true)).toEqual([navigate]);
  });

  test.each([...unlinking, "search-step" as const])(
    "%s, follow mode: rejected, controls disabled",
    (navigation) => {
      for (const hasDestination of [true, false]) {
        const effects = resolve(navigation, "follow-mode", hasDestination);
        expect(effects).not.toContainEqual(unlink);
        expect(effects).not.toContainEqual(navigate);
        expect(effects).toEqual(
          navigation === "text-link"
            ? [{ kind: "notice", message: FOLLOW_MODE_LINK_NOTICE }]
            : [nothing],
        );
      }
    },
  );

  test("controls enabled in local mode, disabled in follow mode", () => {
    expect(ebookNavigationEnabled("local-mode")).toBe(true);
    expect(ebookNavigationEnabled("follow-mode")).toBe(false);
  });

  test("never seeks", () => {
    for (const mode of modes) {
      for (const navigation of [...unlinking, "search-step" as const]) {
        for (const hasDestination of [true, false]) {
          expect(resolve(navigation, mode, hasDestination)).not.toContainEqual(
            seek,
          );
        }
      }
    }
  });

  test.each(
    ([...unlinking, "search-step"] as Array<EbookNavigation>).filter(
      (navigation) => navigation !== "text-link",
    ),
  )("%s without a destination, local mode: does nothing", (navigation) => {
    expect(resolve(navigation, "local-mode", false)).toEqual([nothing]);
  });

  test("a dead link in the text, local mode: a notice, no unlink, no move", () => {
    expect(resolve("text-link", "local-mode", false)).toEqual([
      { kind: "notice", message: DEAD_LINK_NOTICE },
    ]);
  });
});

describe("resolveArrowKey", () => {
  const base: ArrowKeyInput = {
    key: "ArrowRight",
    shift: false,
    otherModifier: false,
    inField: false,
    ebookHasKeys: false,
  };
  const keys: Array<[string, Partial<ArrowKeyInput>, ArrowKeyAction]> = [
    ["audio, →", {}, { kind: "audio-skip", seconds: 15 }],
    ["audio, ←", { key: "ArrowLeft" }, { kind: "audio-skip", seconds: -15 }],
    ["audio, Shift+→", { shift: true }, { kind: "audio-skip", seconds: 60 }],
    [
      "audio, Shift+←",
      { key: "ArrowLeft", shift: true },
      { kind: "audio-skip", seconds: -60 },
    ],
    ["ebook, →", { ebookHasKeys: true }, { kind: "page-turn", direction: 1 }],
    [
      "ebook, ←",
      { key: "ArrowLeft", ebookHasKeys: true },
      { kind: "page-turn", direction: -1 },
    ],
    [
      "ebook, Shift+→",
      { ebookHasKeys: true, shift: true },
      { kind: "chapter-step", direction: 1 },
    ],
    [
      "ebook, Shift+←",
      { key: "ArrowLeft", ebookHasKeys: true, shift: true },
      { kind: "chapter-step", direction: -1 },
    ],
    ["audio, in a field", { inField: true }, { kind: "nothing" }],
    [
      "ebook, in a field",
      { inField: true, ebookHasKeys: true },
      { kind: "nothing" },
    ],
    ["audio, Alt/Ctrl/Meta", { otherModifier: true }, { kind: "nothing" }],
    [
      "ebook, Alt/Ctrl/Meta",
      { otherModifier: true, ebookHasKeys: true },
      { kind: "nothing" },
    ],
    ["another key", { key: "ArrowUp" }, { kind: "nothing" }],
    [
      "another key, ebook",
      { key: " ", ebookHasKeys: true },
      { kind: "nothing" },
    ],
  ];
  test.each(keys)("%s", (_name, input, action) => {
    expect(resolveArrowKey({ ...base, ...input })).toEqual(action);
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
  const base: LinkLocateInput = {
    linked: true,
    pageVisible: true,
    ready: true,
    activeSeq: 7,
    lastLocatedSeq: -1,
  };
  const locates = (input: Partial<LinkLocateInput>) =>
    resolveLinkLocate({ ...base, ...input }).some(
      (effect) => effect.kind === "show-in-ebook",
    );

  test("locates a new active word while linked, visible and ready", () => {
    expect(locates({})).toBe(true);
  });

  test("holds while hidden, unlinked, not ready, unmatched, or the same word", () => {
    expect(locates({ pageVisible: false })).toBe(false);
    expect(locates({ linked: false })).toBe(false);
    expect(locates({ ready: false })).toBe(false);
    expect(locates({ activeSeq: null })).toBe(false);
    expect(locates({ lastLocatedSeq: 7 })).toBe(false);
  });

  test("a minute hidden, back before the reader is ready: one locate, once ready", () => {
    // PlayerView's loop: ask the rule; on a locate, remember the word.
    let last = -1;
    let count = 0;
    const step = (input: Partial<LinkLocateInput>) => {
      const seq = input.activeSeq ?? -1;
      if (locates({ ...input, lastLocatedSeq: last })) {
        last = seq;
        count++;
      }
    };
    step({ activeSeq: 5 }); // playing, visible: located
    last = -1; // the page hides: the last located word is forgotten
    for (let seq = 6; seq < 186; seq++)
      step({ activeSeq: seq, pageVisible: false });
    step({ activeSeq: 186, ready: false }); // back, reader not ready yet
    step({ activeSeq: 186 }); // reader ready: the one locate on return
    step({ activeSeq: 186 }); // no second locate of the same word
    expect(count).toBe(2);
    expect(last).toBe(186);
  });
});
