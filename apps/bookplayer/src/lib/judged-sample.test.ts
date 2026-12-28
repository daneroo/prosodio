import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { writeDraw } from "@prosodio/align/draw-files";
import type { Draw } from "@prosodio/align/draw";

import { readJudgedSample } from "./judged-sample.ts";

const folder = mkdtempSync(join(tmpdir(), "judged-sample-"));
beforeEach(() => {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const text = { before: "a ", matched: "red fox", after: " b" };

function add(step: number, seed: number, day: number, root = "private") {
  const draw: Draw = {
    version: 1,
    root,
    date: `2026-12-${day}T12:00:00.000Z`,
    steps: [{ phraseLength: 6 }],
    step,
    seed,
    books: 1,
    spans: 40,
    matches: ["m1", "m2"].map((id) => ({
      id,
      bookId: `book of ${id}`,
      base: "Book",
      timeSec: 12.5,
      gap: { vttWords: 4, epubWords: 5 },
      vtt: text,
      epub: text,
    })),
  };
  writeDraw(folder, draw);
}

const read = (wanted?: string) =>
  readJudgedSample(folder, "private", wanted, () => 60);
const handIn = (file: string, content: string) =>
  writeFileSync(join(folder, "private-step-3-seed-1", file), content);

describe("which draw", () => {
  test("none yet", () => {
    rmSync(folder, { recursive: true });
    expect(read()).toMatchObject({ draws: [], draw: null, problems: [] });
  });

  test("the one asked for, else the newest", () => {
    add(3, 1, 20);
    add(3, 10, 22);
    add(3, 2, 21);
    add(4, 1, 19);
    const { draws, draw } = read();
    expect(draws.map(({ step, seed }) => [step, seed])).toEqual([
      [3, 1],
      [3, 2],
      [3, 10],
      [4, 1],
    ]);
    expect(draws[0]).toEqual({
      name: "private-step-3-seed-1",
      step: 3,
      seed: 1,
      count: 2,
    });
    expect(draw?.name).toBe("private-step-3-seed-10");
    expect(read("private-step-4-seed-1").draw?.step).toBe(4);
  });

  test("never another one than was asked for, and only from this root", () => {
    add(3, 1, 20);
    add(3, 1, 20, "fixtures");
    for (const wanted of ["fixtures-step-3-seed-1", "../private-step-3-seed-1"])
      expect(read(wanted)).toMatchObject({
        draws: [{ name: "private-step-3-seed-1" }],
        draw: null,
        problems: [`There is no draw ${wanted} to show.`],
      });
  });

  test("one that can't be read is named, and the others still show", () => {
    add(3, 1, 20);
    add(4, 1, 21);
    writeFileSync(join(folder, "private-step-4-seed-1", "draw.json"), "{");
    const { draws, draw, problems } = read();
    expect(draws).toHaveLength(1);
    expect(draw?.step).toBe(3);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith("private-step-4-seed-1/draw.json: ");
  });
});

describe("verdict files", () => {
  beforeEach(() => add(3, 1, 20));

  test("show up on the next read, without a trace on disk", () => {
    expect(read().draw?.judges).toEqual([]);
    handIn("opus.json", `{"m1":{"verdict":"right"}}`);
    handIn("ruling.json", `{"m2":{"verdict":"wrong","cause":"names"}}`);
    const files = () =>
      readdirSync(join(folder, "private-step-3-seed-1")).map((file) => [
        file,
        readFileSync(join(folder, "private-step-3-seed-1", file), "utf8"),
      ]);
    const before = files();
    const { draw, problems } = read();
    expect(draw?.matches.map(({ verdicts, ruling }) => [verdicts, ruling]))
      // prettier-ignore
      .toEqual([
        [{ opus: { verdict: "right" } }, undefined],
        [{}, { verdict: "wrong", cause: "names" }],
      ]);
    expect(problems).toEqual([]);
    expect(files()).toEqual(before);
  });

  test.each([
    ["empty", ""],
    ["half written", `{"m1":{"verdict":"ri`],
    ["in another form", `{"m1":{"verdict":"wrong"}}`],
  ])("one that is %s is named, and the others count", (_, content) => {
    handIn("astra.json", `{"m1":{"verdict":"right"}}`);
    handIn("opus.json", content);
    const { draw, problems } = read();
    expect(draw?.judges).toEqual(["astra"]);
    expect(draw?.matches).toHaveLength(2);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toStartWith("private-step-3-seed-1/opus.json: ");
  });

  test("a problem doesn't tell the browser where the draws are", () => {
    handIn("opus.json", "{");
    expect(JSON.stringify(read())).not.toContain(folder);
  });
});

test("tells a book with an unknown length from one that is gone", () => {
  add(3, 1, 20);
  const { audioSec } = readJudgedSample(folder, "private", undefined, (id) =>
    id === "book of m1" ? null : undefined,
  );
  expect(audioSec).toEqual({ "book of m1": null });
});
