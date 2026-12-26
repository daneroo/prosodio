import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import {
  COLOR_NAMES,
  lookAlikes,
  rawColorsInSource,
  stylesheetColors,
} from "./colors";

const app = join(import.meta.dir, "..");
const { list, strays } = stylesheetColors(
  await Bun.file(join(app, "src/styles.css")).text(),
);

describe("the color list in styles.css", () => {
  test("holds exactly the closed list, each value once", () => {
    expect(list.map(({ name }) => name)).toEqual(COLOR_NAMES);
  });

  test("has no color anywhere else in the stylesheet", () => {
    expect(strays).toEqual([]);
  });

  test("has no two values that look alike", () => {
    expect(lookAlikes(list)).toEqual([]);
  });

  test("gives the web manifest its page color", async () => {
    const manifest = await Bun.file(
      join(app, "public/manifest.webmanifest"),
    ).json();
    const page = list.find(({ name }) => name === "page")?.value;
    expect(manifest.background_color).toBe(page);
    expect(manifest.theme_color).toBe(page);
  });
});

test("no component holds a raw color", async () => {
  // The lab keeps its own until #103.
  const exempt = /\/lab[./]|\.test\.|routeTree\.gen/;
  const offenders: Array<string> = [];
  let scanned = 0;
  for await (const file of new Bun.Glob("src/**/*.{ts,tsx}").scan(app)) {
    if (exempt.test(file)) continue;
    scanned++;
    for (const color of rawColorsInSource(
      await Bun.file(join(app, file)).text(),
    )) {
      offenders.push(`${file}: ${color}`);
    }
  }
  expect(scanned).toBeGreaterThan(20);
  expect(offenders).toEqual([]);
});

describe("the rules catch", () => {
  test.each([
    [`<p className="hover:text-slate-400/50" />`],
    [`<p className={on ? "bg-white" : "flex"} />`],
    ["<p className={`p-1 text-cyan-${shade}`} />"],
    [`<p className="bg-[#0f172a]" />`],
    [`<p style={{ color: "red" }} />`],
    [`<path fill="#fff" />`],
    [`<p className="bg-[red]" />`],
    [`<p className="bg-primary/40" />`],
    [`const rule = { color: "rgb(1 2 3) !important" };`],
  ])("a raw color in %s", (source) => {
    expect(rawColorsInSource(source)).toHaveLength(1);
  });

  test("nothing in names, currentColor or comments", () => {
    const source = `// #0f172a, text-slate-400
      <svg className="bg-page text-content" stroke="currentColor" fill="none" />`;
    expect(rawColorsInSource(source)).toEqual([]);
  });

  test("a value written twice, or almost", () => {
    const pair = (a: string, b: string) => [
      { name: "a", value: a },
      { name: "b", value: b },
    ];
    expect(lookAlikes(pair("#0f172a", "#0f172a"))).toEqual(["a ~ b"]);
    expect(lookAlikes(pair("#0f172a", "#0f172b"))).toEqual(["a ~ b"]);
    expect(lookAlikes(pair("#0f172a", "#e2e8f0"))).toEqual([]);
  });

  test("a color in the stylesheet outside the list", () => {
    const css = `:root { --color-a: #123456; --color-b: var(--color-slate-900); }
      p { background: #fff; color: white; }`;
    expect(stylesheetColors(css)).toEqual({
      list: [{ name: "a", value: "#123456" }],
      strays: ["-slate-900", "#fff", "white"],
    });
  });
});
