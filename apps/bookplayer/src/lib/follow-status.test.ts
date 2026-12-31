import { describe, expect, test } from "bun:test";

import type { FollowStatus } from "./follow-session.ts";
import { followStatus, formatTickAge } from "./follow-status.ts";
import type { FollowResolution } from "./identity-map.ts";

const RUNNING = { audioPosition: 100, frozen: false, tickAgeMs: 5000 };
const FROZEN = { audioPosition: 100, frozen: true, tickAgeMs: 20_000 };

const session = (status: FollowStatus, result?: FollowResolution) => ({
  status,
  resolution: result ? { itemId: "A", result } : null,
});

/** Icons as "name tone". */
const icons = (...args: Parameters<typeof followStatus>) =>
  followStatus(...args).icons.map(({ name, tone }) => `${name} ${tone}`);

describe("follow status with an audio position", () => {
  test.each([
    [
      "all is well",
      "authenticated",
      RUNNING,
      ["connected quiet", "playing quiet"],
    ],
    ["frozen", "authenticated", FROZEN, ["connected quiet", "frozen quiet"]],
    [
      "reconnecting",
      "reconnecting",
      RUNNING,
      ["connecting warning", "playing quiet"],
    ],
  ] as const)("%s", (_, status, reading, expected) => {
    expect(icons(session(status), reading)).toEqual([...expected]);
    expect(followStatus(session(status), reading).message).toBeNull();
  });

  test("a rejected key shows its icon beside the times", () => {
    const status = followStatus(session("rejected"), RUNNING);
    expect(status.icons.map(({ name, tone }) => [name, tone])).toEqual([
      ["disconnected", "error"],
      ["playing", "quiet"],
    ]);
    expect(status).toMatchObject({ message: null, needsKey: true });
  });
});

describe("follow status without one", () => {
  test.each([
    [
      "waiting",
      session("authenticated"),
      ["connected quiet", "waiting quiet"],
      "Waiting for playback",
      "quiet",
    ],
    [
      "starting",
      session("idle"),
      ["connecting quiet", "waiting quiet"],
      "Connecting",
      "quiet",
    ],
    [
      "connecting",
      session("connecting"),
      ["connecting quiet", "waiting quiet"],
      "Connecting",
      "quiet",
    ],
    [
      "reconnecting",
      session("reconnecting"),
      ["connecting warning", "waiting quiet"],
      "Reconnecting",
      "warning",
    ],
    [
      "not in this library",
      session("authenticated", { unmatched: true, title: "Dune" }),
      ["connected quiet", "not-in-library warning"],
      "Not in this library: Dune",
      "warning",
    ],
    [
      "not in this library, while reconnecting",
      session("reconnecting", { unmatched: true, title: "Dune" }),
      ["connecting warning", "not-in-library warning"],
      "Not in this library: Dune",
      "warning",
    ],
    [
      "an item the server doesn't know",
      session("authenticated", { unknown: true }),
      ["connected quiet", "not-in-library warning"],
      "Can't identify the item playing yet",
      "warning",
    ],
    [
      "key rejected",
      session("rejected"),
      ["disconnected error"],
      "Key rejected: set a new key",
      "error",
    ],
    [
      "no key",
      session("no-key"),
      ["disconnected error"],
      "No key: set one",
      "error",
    ],
    [
      "not configured",
      null,
      ["disconnected error"],
      "Follow mode is not configured",
      "error",
    ],
  ] as const)("%s", (_, state, expected, text, tone) => {
    expect(icons(state, null)).toEqual([...expected]);
    expect(followStatus(state, null).message).toEqual({ text, tone });
  });

  test("only a missing or rejected key asks for one", () => {
    const needsKey = (state: Parameters<typeof followStatus>[0]) =>
      followStatus(state, null).needsKey;
    expect(needsKey(session("no-key"))).toBe(true);
    expect(needsKey(session("rejected"))).toBe(true);
    expect(needsKey(session("authenticated"))).toBe(false);
    expect(needsKey(null)).toBe(false);
  });
});

test.each([
  [0, "0s"],
  [9_600, "10s"],
  [99_000, "99s"],
  [120_000, "2m"],
  [3_600_000, "60m"],
  [2 * 3_600_000, "2h"],
])("tick age %p ms is %p", (ms, text) => {
  expect(formatTickAge(ms)).toBe(text);
});
