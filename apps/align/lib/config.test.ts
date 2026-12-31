import { expect, test } from "bun:test";
import { existsSync } from "node:fs";

import { config } from "./config.ts";

test("both roots are configured; the committed fixtures are found", () => {
  expect(config.roots.map((r) => r.name)).toEqual(["fixtures", "private"]);
  const [fixtures] = config.roots;
  expect(existsSync(fixtures!.corporaDir)).toBe(true);
  expect(existsSync(fixtures!.transcriptionsDir)).toBe(true);
});
