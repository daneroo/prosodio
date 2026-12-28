import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  drawsFolder,
  listDraws,
  readDraw,
  unusedSeed,
  writeDraw,
} from "./draw-files.ts";
import { DRAW_VERSION, type Draw, type DrawnMatch } from "./draw.ts";

const repo = mkdtempSync(join(tmpdir(), "align-draws-"));
const folder = drawsFolder(repo);
beforeEach(() => rmSync(folder, { recursive: true, force: true }));
afterAll(() => rmSync(repo, { recursive: true, force: true }));

const match = (id: string): DrawnMatch => ({
  id,
  bookId: "b",
  base: "Book",
  timeSec: 12.5,
  gap: { vttWords: 4, epubWords: 5 },
  vtt: { before: "a ", matched: "red fox", after: " b" },
  epub: { before: "c ", matched: "red fox", after: " d" },
});
const draw = (seed: number, ids = ["m1", "m2", "m3"]): Draw => ({
  version: DRAW_VERSION,
  root: "fixtures",
  date: "2026-12-27T12:00:00.000Z",
  steps: [{ phraseLength: 6 }, { phraseLength: 2, gapLimit: 10 }],
  step: 2,
  seed,
  books: 1,
  spans: 40,
  matches: ids.map(match),
});
const name = "fixtures-step-2-seed-1";
const handIn = (file: string, given: unknown) =>
  writeFileSync(join(folder, name, file), JSON.stringify(given));

describe("writeDraw", () => {
  test("a draw is read back as it was written, without verdicts", () => {
    writeDraw(folder, draw(1));
    expect(listDraws(folder)).toEqual([name]);
    const { judges, invalid, matches, ...rest } = readDraw(folder, name);
    const { matches: written, ...settings } = draw(1);
    expect({ judges, invalid }).toEqual({ judges: [], invalid: [] });
    expect(rest).toEqual(settings);
    expect(matches).toEqual(written.map((m) => ({ ...m, verdicts: {} })));
  });

  test("drawing again changes neither the earlier draw nor its verdicts", () => {
    const path = writeDraw(folder, draw(1));
    handIn("opus.json", { m1: { verdict: "right" } });
    const files = [path, join(folder, name, "opus.json")];
    const before = files.map((file) => readFileSync(file, "utf8"));

    expect(() => writeDraw(folder, draw(1, ["other"]))).toThrow("another seed");
    writeDraw(folder, draw(unusedSeed(folder, { root: "fixtures", step: 2 })));

    expect(files.map((file) => readFileSync(file, "utf8"))).toEqual(before);
    expect(listDraws(folder)).toEqual([name, "fixtures-step-2-seed-2"]);
  });

  test("a folder without a draw in it still counts as taken", () => {
    mkdirSync(join(folder, name), { recursive: true });
    expect(() => writeDraw(folder, draw(1))).toThrow("another seed");
    expect(listDraws(folder)).toEqual([]);
  });

  test("no draws yet", () => {
    expect(listDraws(folder)).toEqual([]);
    expect(unusedSeed(folder, { root: "fixtures", step: 2 })).toBe(1);
  });
});

describe("readDraw", () => {
  beforeEach(() => writeDraw(folder, draw(1)));

  test("puts each judge's verdicts and the rulings beside the matches", () => {
    const wrong = { verdict: "wrong", cause: "common words", doubt: "short" };
    handIn("opus.json", { m1: { verdict: "right" }, m2: wrong });
    handIn("astra.json", { m1: { verdict: "right" } });
    handIn("ruling.json", { m2: { verdict: "right" } });
    const { judges, matches } = readDraw(folder, name);
    expect(judges).toEqual(["astra", "opus"]);
    expect(
      matches.map(({ verdicts, ruling }) => ({ verdicts, ruling })),
    ).toEqual([
      {
        verdicts: { astra: { verdict: "right" }, opus: { verdict: "right" } },
        ruling: undefined,
      },
      { verdicts: { opus: wrong }, ruling: { verdict: "right" } },
      { verdicts: {}, ruling: undefined },
    ] as never);
  });

  test.each([
    ["a wrong match without a cause", { m1: { verdict: "wrong" } }, "cause"],
    ["an empty cause", { m1: { verdict: "wrong", cause: " " } }, "cause"],
    ["another word than right or wrong", { m1: { verdict: "maybe" } }, "m1"],
    ["an id that isn't in the draw", { m9: { verdict: "right" } }, '"m9"'],
  ])("leaves out a file with %s, and says why", (_, given, why) => {
    for (const file of ["opus.json", "ruling.json"]) handIn(file, given);
    handIn("astra.json", { m1: { verdict: "right" } });
    const { judges, invalid, matches } = readDraw(folder, name);
    expect(judges).toEqual(["astra"]);
    expect(matches[0]!.ruling).toBeUndefined();
    expect(invalid.map(({ file }) => file)).toEqual([
      "opus.json",
      "ruling.json",
    ]);
    for (const { problem } of invalid) expect(problem).toContain(why);
  });

  test("a file that isn't JSON is invalid too", () => {
    writeFileSync(join(folder, name, "opus.json"), "{");
    expect(readDraw(folder, name).invalid).toHaveLength(1);
  });
});
