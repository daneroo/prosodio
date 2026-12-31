import { describe, expect, test } from "bun:test";

import {
  alignRight,
  fit,
  formatCount,
  formatHm,
  formatHms,
  formatIsoDate,
  formatIsoMinute,
  formatSize,
  shortenName,
} from "./format.ts";

const BANKS = "Iain M. Banks - Culture 08 - Matter";
const REYNOLDS = "Alastair Reynolds - Revelation Space 01 - Revelation Space";

describe("shortenName", () => {
  test.each([
    // fits: unchanged
    [BANKS, 35, BANKS],
    ["Short", 10, "Short"],
    // 1. the middle part shrinks first, keeping its end, never below 6 chars
    [REYNOLDS, 40, "…Reynolds - …ce 01 - Revelation Space"],
    // 2. then the author drops first names word by word
    [BANKS, 30, "…M. Banks - …re 08 - Matter"],
    [BANKS, 25, "…Banks - …re 08 - Matter"],
    // 3. then the title's end is cut
    [BANKS, 20, "…Banks - …re 08 - M…"],
    [REYNOLDS, 30, "…Reynolds - …ce 01 - Revelati…"],
    [
      "Steven Erikson - Malazan Book of the Fallen 03 - Memories of Ice",
      30,
      "…Erikson - …en 03 - Memories …",
    ],
    // no middle part: author, then title
    [
      "Ursula K. Le Guin - The Left Hand of Darkness",
      30,
      "…Guin - The Left Hand of Dark…",
    ],
    // no " - ": cut in the middle, 40% kept at the head
    [
      "A Very Long Name Without Any Separators At All",
      20,
      "A Very L…tors At All",
    ],
    ["A Very Long Name Without Any Separators At All", 11, "A Ve…At All"],
    // below 4 columns: a plain cut
    [BANKS, 3, "Iai"],
  ])("%p in %p → %p", (name, width, expected) => {
    const short = shortenName(name, width);
    expect(short).toBe(expected);
    expect(short.length).toBeLessThanOrEqual(width);
  });
});

describe("formats", () => {
  test.each([
    [0, "0M"],
    [512 * 2 ** 20, "512M"],
    [2 ** 30 - 2 ** 20, "1023M"],
    [2 ** 30, "1.0G"],
    [67.5 * 2 ** 30, "67.5G"],
  ])("formatSize(%p) → %p", (bytes, expected) => {
    expect(formatSize(bytes)).toBe(expected);
  });

  test.each([
    [0, "0m"],
    [45 * 60, "45m"],
    [59 * 60 + 29, "59m"],
    [59 * 60 + 30, "1h00m"],
    [12 * 3600 + 23 * 60, "12h23m"],
  ])("formatHm(%p) → %p", (sec, expected) => {
    expect(formatHm(sec)).toBe(expected);
  });

  test.each([
    [0, "0s"],
    [7.9, "7s"],
    [5 * 60 + 12, "5m12s"],
    [3600 + 2 * 60 + 3, "1h02m03s"],
  ])("formatHms(%p) → %p", (sec, expected) => {
    expect(formatHms(sec)).toBe(expected);
  });

  test("formatIsoDate is the UTC calendar date", () => {
    expect(formatIsoDate(Date.UTC(2024, 2, 1, 23, 59))).toBe("2024-03-01");
  });

  test("formatIsoMinute is the UTC time to the minute", () => {
    expect(formatIsoMinute(Date.parse("2026-12-03T02:07:14.949Z"))).toBe(
      "2026-12-03T02:07Z",
    );
  });

  test("formatCount groups thousands", () => {
    expect(formatCount(1001)).toBe("1,001");
    expect(formatCount(337)).toBe("337");
  });

  test("fit pads or cuts with …; alignRight pads left", () => {
    expect(fit("abc", 5)).toBe("abc  ");
    expect(fit("abcdef", 4)).toBe("abc…");
    expect(alignRight("1.1G", 6)).toBe("  1.1G");
    expect(alignRight("1234567", 6)).toBe("123456");
  });
});
