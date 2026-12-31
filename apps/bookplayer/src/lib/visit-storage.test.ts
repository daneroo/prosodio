/** What a visit and a normal opening read and write in localStorage, through
 *  the two hooks of the player that use it. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";

import { useAudioTransport } from "#/lib/audio-transport";
import { useTranscriptPanelChoices } from "#/lib/transcript-panel-choices";

const AUDIO_KEY = "bookplayer:book:audio";
const PANEL_KEYS = [
  "bookplayer:align-open",
  "bookplayer:transcript-view",
  "bookplayer:transcript-steps",
];
const GLOBALS = [
  "window",
  "document",
  "localStorage",
  "HTMLMediaElement",
  "HTMLInputElement",
  "HTMLTextAreaElement",
  "HTMLSelectElement",
  "IS_REACT_ACT_ENVIRONMENT",
] as const;

const originals = GLOBALS.map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
);
let dom: JSDOM;
let root: Root;
let values: Map<string, string>;
/** Every read and write, as `get key` or `set key`. */
let uses: Array<string>;
let transport: ReturnType<typeof useAudioTransport>;
let choices: ReturnType<typeof useTranscriptPanelChoices>;

function Probe({ visitTime }: { visitTime?: number }) {
  transport = useAudioTransport("book", visitTime);
  choices = useTranscriptPanelChoices({
    openAtFirst: true,
    visiting: visitTime !== undefined,
    localMode: true,
  });
  return createElement("audio", { ref: transport.ref });
}

function FollowProbe() {
  choices = useTranscriptPanelChoices({
    openAtFirst: true,
    visiting: false,
    localMode: false,
  });
  return null;
}

/** The parts of an audio element that jsdom leaves out. */
function fakeAudio(audio: HTMLAudioElement) {
  let time = 0;
  let paused = true;
  const fire = (name: string) =>
    audio.dispatchEvent(new dom.window.Event(name));
  Object.defineProperties(audio, {
    readyState: { configurable: true, value: 0 },
    duration: { value: 1000 },
    paused: { get: () => paused },
    currentTime: {
      get: () => time,
      set: (next: number) => {
        time = next;
        fire("timeupdate");
      },
    },
    play: {
      value: async () => {
        paused = false;
        fire("play");
      },
    },
    pause: {
      value: () => {
        paused = true;
        fire("pause");
      },
    },
  });
  return {
    load: () => {
      Object.defineProperty(audio, "readyState", { value: 4 });
      fire("loadedmetadata");
    },
    /** Plays on to `sec`, long enough after the last save to save again. */
    playTo: (sec: number) => {
      const now = Date.now;
      Date.now = () => now() + 3_600_000 + sec * 1000;
      audio.currentTime = sec;
      Date.now = now;
    },
    end: () => {
      paused = true;
      fire("ended");
    },
  };
}

/** Opens the player and loads its audio. */
async function open(visitTime?: number) {
  await act(async () =>
    root.render(createElement(Probe, { key: visitTime ?? "", visitTime })),
  );
  const audio = fakeAudio(transport.ref.current!);
  await act(async () => audio.load());
  return audio;
}

const leave = () => act(async () => root.render(null));

/** Plays, pauses, seeks, skips, plays to the end and leaves. */
async function listenAndLeave(audio: ReturnType<typeof fakeAudio>) {
  await act(async () => transport.togglePlay());
  expect(transport.playing).toBeTrue();
  await act(async () => audio.playTo(310));
  await act(async () => transport.togglePlay());
  expect(transport.playing).toBeFalse();
  await act(async () => transport.seek(500));
  await act(async () => transport.skip(-15));
  expect(transport.currentTime).toBe(485);
  await act(async () => transport.togglePlay());
  await act(async () => audio.playTo(1000));
  await act(async () => audio.end());
  await act(async () => transport.seek(700));
  await leave();
}

beforeEach(() => {
  dom = new JSDOM('<main id="root"></main>', { url: "http://localhost" });
  values = new Map([[AUDIO_KEY, "120"]]);
  uses = [];
  const { window } = dom;
  const fakes: Record<(typeof GLOBALS)[number], unknown> = {
    window,
    document: window.document,
    localStorage: {
      getItem: (key: string) => {
        uses.push(`get ${key}`);
        return values.get(key) ?? null;
      },
      setItem: (key: string, value: string) => {
        uses.push(`set ${key}`);
        values.set(key, value);
      },
    },
    HTMLMediaElement: window.HTMLMediaElement,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    HTMLSelectElement: window.HTMLSelectElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of GLOBALS) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: fakes[key],
    });
  }
  root = createRoot(window.document.querySelector("#root")!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

const usesOf = (keys: Array<string>) =>
  uses.filter((use) => keys.some((key) => use.endsWith(` ${key}`)));

describe("the saved audio position", () => {
  test("a visit starts at its time, paused", async () => {
    await open(300);
    expect(transport.currentTime).toBe(300);
    expect(transport.ref.current!.currentTime).toBe(300);
    expect(transport.playing).toBeFalse();
  });

  test("a visit neither reads nor writes it", async () => {
    await listenAndLeave(await open(300));
    expect(usesOf([AUDIO_KEY])).toEqual([]);
    expect(values.get(AUDIO_KEY)).toBe("120");
  });

  test("a visit left before its audio loads doesn't either", async () => {
    await act(async () =>
      root.render(createElement(Probe, { visitTime: 300 })),
    );
    expect(transport.currentTime).toBe(300);
    await leave();
    expect(usesOf([AUDIO_KEY])).toEqual([]);
  });

  test("the book opened normally after a visit resumes at it", async () => {
    await open(300);
    await open();
    expect(transport.currentTime).toBe(120);
    expect(values.get(AUDIO_KEY)).toBe("120");
  });

  test("a normal opening keeps it up to date", async () => {
    await listenAndLeave(await open());
    expect(values.get(AUDIO_KEY)).toBe("700");
  });

  test.each(["0", "-3", "1000", "", "abc"])(
    "a saved %p is not a place to resume at",
    async (saved) => {
      values.set(AUDIO_KEY, saved);
      await open();
      expect(transport.currentTime).toBe(0);
    },
  );
});

describe("the transcript panel's choices", () => {
  const stored = ["0", "cues", "0"];
  beforeEach(() => PANEL_KEYS.forEach((key, i) => values.set(key, stored[i]!)));
  const shown = () => [choices.open, choices.view, choices.steps?.shown];
  const toggleAll = async () => {
    await act(async () => choices.toggleOpen());
    await act(async () =>
      choices.chooseView(choices.view === "cues" ? "alignment" : "cues"),
    );
    await act(async () => choices.steps?.onToggle());
  };

  test("a visit shows the alignment view with steps, whatever is stored", async () => {
    await open(300);
    expect(shown()).toEqual([true, "alignment", true]);
  });

  test("a visit leaves the stored ones alone, even when toggled", async () => {
    await open(300);
    await toggleAll();
    expect(shown()).toEqual([false, "cues", false]);
    await leave();
    expect(usesOf(PANEL_KEYS)).toEqual([]);
  });

  test("a normal opening shows the stored ones and stores each change", async () => {
    await open();
    expect(shown()).toEqual([false, "cues", false]);
    await toggleAll();
    expect(shown()).toEqual([true, "alignment", true]);
    expect(PANEL_KEYS.map((key) => values.get(key))).toEqual([
      "1",
      "alignment",
      "1",
    ]);
  });

  test("steps are off until chosen", async () => {
    values.clear();
    await open();
    expect(shown()).toEqual([true, "alignment", false]);
  });

  test("follow mode has no steps, whatever is stored", async () => {
    values.set("bookplayer:transcript-steps", "1");
    await act(async () => root.render(createElement(FollowProbe)));
    expect(choices.steps).toBeNull();
  });
});
