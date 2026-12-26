import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { parseAudioChapters, readAudioChapters } from "./audio-chapters.ts";

const FIXTURES = join(import.meta.dir, "../../fixtures/audio");

const parse = (output: unknown) => parseAudioChapters(JSON.stringify(output));

describe("parseAudioChapters", () => {
  test("ordinary chapters: their starts, in order", () => {
    expect(
      parse({
        chapters: [
          { start_time: "0.000000", tags: { title: "One" } },
          { start_time: "1800.250000", tags: { title: "Three" } },
          { start_time: "905.500000", tags: { title: "Two" } },
        ],
      }),
    ).toEqual([{ startSec: 0 }, { startSec: 905.5 }, { startSec: 1800.25 }]);
  });

  test("none", () => {
    expect(parse({ chapters: [] })).toEqual([]);
    expect(parse({})).toEqual([]);
  });

  test("one", () => {
    expect(parse({ chapters: [{ start_time: "0.000000" }] })).toEqual([
      { startSec: 0 },
    ]);
  });

  test("missing titles make no difference", () => {
    expect(
      parse({
        chapters: [
          { start_time: "0.000000", tags: { title: "One" } },
          { start_time: "60.000000", tags: {} },
          { start_time: "120.000000" },
        ],
      }),
    ).toEqual([{ startSec: 0 }, { startSec: 60 }, { startSec: 120 }]);
  });

  test.each([
    ["empty", ""],
    ["cut off", '{"chapters": [{"start_time": "0.0'],
    ["not an object", "null"],
    ["chapters not a list", '{"chapters": "none"}'],
    ["a chapter that is null", '{"chapters": [null]}'],
    [
      "one start missing",
      '{"chapters": [{"start_time": "0.0"}, {}, {"start_time": "9.0"}]}',
    ],
    [
      "one start unreadable",
      '{"chapters": [{"start_time": "0.0"}, {"start_time": "N/A"}]}',
    ],
  ])("malformed (%s): no chapters", (_, output) => {
    expect(parseAudioChapters(output)).toEqual([]);
  });
});

describe("readAudioChapters", () => {
  test.skipIf(!Bun.which("ffprobe"))("a file's chapter marks", async () => {
    expect(await readAudioChapters(join(FIXTURES, "alice-30m.m4b"))).toEqual([
      { startSec: 0 },
      { startSec: 1046 },
    ]);
  });

  test("a failed probe gives no chapters", async () => {
    expect(await readAudioChapters(join(FIXTURES, "missing.m4b"))).toEqual([]);
  });
});
