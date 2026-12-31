import { expect, test } from "bun:test";

import manifest from "../package.json";

test("every line of `bun run help` is about a script that exists", () => {
  const helped = Object.values(manifest["scripts-help"]).flatMap(Object.keys);
  const scripts = Object.keys(manifest.scripts);
  expect(helped.filter((name) => !scripts.includes(name))).toEqual([]);
});
