import { expect, test } from "bun:test";

import { hourLabels, secondsPerAudioBar } from "./audio-axis.ts";

test.each([
  [0, 5],
  [8.2, 5],
  [12.5, 5],
  [12.6, 10],
  [70, 30],
  [400, 60],
])("%d hours of audio have bars of %d minutes", (hours, minutes) => {
  expect(secondsPerAudioBar(hours * 3600)).toBe(minutes * 60);
});

test("hours are written where they start", () => {
  expect(hourLabels(25, 600)).toEqual(
    Array.from({ length: 25 }, (_, bar) =>
      bar % 6 === 0 && bar < 24 ? `${bar / 6} h` : "",
    ),
  );
});

test("a long book skips hours, never the first", () => {
  const written = hourLabels(140, 1800).filter((label) => label !== "");
  expect(written.slice(0, 2)).toEqual(["0 h", "10 h"]);
  expect(written.length).toBeLessThanOrEqual(12);
});
