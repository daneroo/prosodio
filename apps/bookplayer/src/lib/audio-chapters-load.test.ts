import { afterEach, beforeEach, expect, test } from "bun:test";

import type { AudioChapterStart } from "@prosodio/corpus";
import { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";

import { useAudioChapters } from "./audio-chapters-load.ts";
import type { AudioChaptersRequest } from "./audio-chapters-load.ts";

const ONE = [{ startSec: 0 }, { startSec: 100 }];
const TWO = [{ startSec: 0 }, { startSec: 222 }];

const GLOBALS = ["window", "document", "IS_REACT_ACT_ENVIRONMENT"] as const;
const originals = GLOBALS.map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
);
let dom: JSDOM;
let root: Root;
/** What each render got, with the book it was for. */
let renders: Array<[string, Array<AudioChapterStart> | null]>;
let answers: Map<string, Answer>;

interface Answer {
  resolve: (chapters: Array<AudioChapterStart>) => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
}

const request: AudioChaptersRequest = ({ data, signal }) =>
  new Promise((resolve, reject) =>
    answers.set(data, { resolve, reject, signal }),
  );

function Probe({ bookId }: { bookId: string }) {
  renders.push([bookId, useAudioChapters(bookId, request)]);
  return null;
}

const show = (bookId: string) =>
  act(async () => root.render(createElement(Probe, { bookId })));

beforeEach(() => {
  dom = new JSDOM('<main id="root"></main>');
  const values = [dom.window, dom.window.document, true];
  GLOBALS.forEach((key, i) =>
    Object.defineProperty(globalThis, key, {
      configurable: true,
      value: values[i],
    }),
  );
  renders = [];
  answers = new Map();
  root = createRoot(dom.window.document.querySelector("#root")!);
});

afterEach(async () => {
  await act(async () => root.unmount());
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  dom.window.close();
});

test("not known until the answer comes", async () => {
  await show("one");
  expect(renders.at(-1)).toEqual(["one", null]);
  await act(async () => answers.get("one")?.resolve(ONE));
  expect(renders.at(-1)).toEqual(["one", ONE]);
});

test("a failed request gives no chapters", async () => {
  await show("one");
  await act(async () => answers.get("one")?.reject(new Error("offline")));
  expect(renders.at(-1)).toEqual(["one", []]);
});

test("a book switch never shows the previous book's chapters", async () => {
  await show("one");
  await act(async () => answers.get("one")?.resolve(ONE));
  await show("two");
  await act(async () => answers.get("two")?.resolve(TWO));
  const forTwo = renders.filter(([bookId]) => bookId === "two");
  expect(forTwo[0]).toEqual(["two", null]);
  expect(forTwo.at(-1)).toEqual(["two", TWO]);
  expect(forTwo).not.toContainEqual(["two", ONE]);
});

test("the previous book's late answer is dropped", async () => {
  await show("one");
  await show("two");
  expect(answers.get("one")?.signal?.aborted).toBeTrue();
  await act(async () => answers.get("one")?.resolve(ONE));
  expect(renders.at(-1)).toEqual(["two", null]);
});
