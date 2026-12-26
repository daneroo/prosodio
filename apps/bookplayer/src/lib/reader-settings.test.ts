import { describe, expect, test } from "bun:test";

import { parseStoredSettings } from "./reader-settings.ts";

describe("reader settings", () => {
  test("nothing stored gives the defaults", () => {
    expect(
      parseStoredSettings({ theme: null, font: null, trailPersistence: null }),
    ).toEqual({ theme: "default", font: "iowan", trailPersistenceMs: 1000 });
  });

  test("keeps the values stored before the settings panel", () => {
    expect(
      parseStoredSettings({
        theme: "dark",
        font: "charter",
        trailPersistence: "0",
      }),
    ).toEqual({ theme: "dark", font: "charter", trailPersistenceMs: 0 });
  });

  test("an unknown value falls back alone, the others stay", () => {
    expect(
      parseStoredSettings({
        theme: "sepia",
        font: "georgia",
        trailPersistence: "700",
      }),
    ).toEqual({ theme: "default", font: "georgia", trailPersistenceMs: 700 });
  });
});
