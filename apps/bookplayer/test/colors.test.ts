import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { LOCKUP_COLORS } from "@prosodio/logo";
import { compile } from "tailwindcss";

import {
  COLOR_NAMES,
  colorValue,
  contrast,
  lookAlikes,
  rawColorsInSource,
  stylesheetColors,
} from "./colors";

const app = join(import.meta.dir, "..");
const stylesheet = await Bun.file(join(app, "src/styles.css")).text();
const { list, strays } = stylesheetColors(stylesheet);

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

  test("takes its primary from the logo's amber", () => {
    expect(colorValue(stylesheet, "color-primary")).toBe(LOCKUP_COLORS.logo);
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

describe("contrast", () => {
  const value = (name: string) => colorValue(stylesheet, `color-${name}`);

  test("the dark ebook's text has the highest of the text colors", () => {
    const dark = stylesheet.split('[data-reader-theme="dark"] {')[1];
    if (!dark) throw new Error("No dark reading theme in styles.css");
    // The theme's names point back into the list, which comes before it.
    const css = dark + stylesheet;
    const page = colorValue(css, "ebook-page");
    const ebook = contrast(colorValue(css, "ebook-text"), page);
    for (const name of [
      "quiet",
      "faint",
      "primary",
      "error",
      "warning",
      "success",
    ]) {
      expect(ebook, name).toBeGreaterThan(contrast(value(name), page));
    }
  });

  test.each([
    ["quiet", 4.5],
    ["faint", 3],
  ])("%s text is at least %d:1 on every app background", (name, least) => {
    for (const background of ["page", "surface", "raised"]) {
      expect(
        contrast(value(name), value(background)),
        background,
      ).toBeGreaterThanOrEqual(least);
    }
  });

  test("text on primary is at least 4.5:1", () => {
    expect(
      contrast(value("on-primary"), value("primary")),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

test("Tailwind's own palette is off", async () => {
  const { build } = await compile(stylesheet, {
    loadStylesheet: async () => {
      const path = Bun.resolveSync("tailwindcss/index.css", app);
      return { path, base: app, content: await Bun.file(path).text() };
    },
  });
  const css = build(["bg-slate-900", "text-white", "bg-page"]);
  expect(css).toContain(".bg-page");
  expect(css).not.toContain("slate");
  expect(css).not.toContain(".text-white");
});

test("no component holds a raw color", async () => {
  // The logo boards need no exemption: the logo's colors come from its package.
  const exempt = /\.test\.|routeTree\.gen/;
  const offenders: Array<string> = [];
  let scanned = 0;
  for (const root of [
    join(app, "src"),
    join(app, "../../components/logo-ui/src"),
  ]) {
    for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan(root)) {
      if (exempt.test(file)) continue;
      scanned++;
      for (const color of rawColorsInSource(
        await Bun.file(join(root, file)).text(),
      )) {
        offenders.push(`${file}: ${color}`);
      }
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
