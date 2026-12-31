import { readFileSync } from "node:fs";
/**
 * The color rules of docs/styling.md, as functions over source text, so
 * colors.test.ts can hold them to the app's files and to made-up ones.
 */
import { createRequire } from "node:module";

import ts from "typescript";

/** The closed list. A new name needs Daniel's yes. */
export const COLOR_NAMES = [
  "page",
  "surface",
  "raised",
  "content",
  "quiet",
  "faint",
  "primary",
  "error",
  "warning",
  "success",
  "paper",
  "search-highlight",
];

/** Closer than this (OKLab distance, transparency ignored), two values look
 *  alike. For scale, in Tailwind's palette red-400 and rose-400 are 0.03
 *  apart, amber-300 and amber-400 0.056, slate-200 and slate-300 0.061. */
const LOOK_ALIKE = 0.065;

const literal =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi;

/** Tailwind's own hues (slate, cyan, …), from the palette it ships. */
const hues = [
  ...new Set(
    [
      ...readFileSync(
        createRequire(import.meta.url).resolve("tailwindcss/theme.css"),
        "utf8",
      ).matchAll(/--color-([a-z]+)-\d+:/g),
    ].map((match) => match[1]),
  ),
];
const palette = new RegExp(
  `-(?:(?:${hues.join("|")})-(?:\\d+|$)|(?:black|white)\\b)`,
  "g",
);

/** A tint at a strength of its own, like `bg-primary/40`. */
const ownTint = new RegExp(`-(?:${COLOR_NAMES.join("|")})/[\\d[]`, "g");

/** CSS color names among the words of a value. "hex" is null for system colors
 *  and currentColor, which hold no value. */
function namedColors(value: string): Array<string> {
  return (value.match(/[\w-]+/g) ?? []).filter(
    (word) =>
      /^[a-z]+$/i.test(word) &&
      word !== "transparent" &&
      Bun.color(word, "hex") !== null,
  );
}

/** Raw colors in a component's strings: palette classes, hex, color functions,
 *  CSS color names, and tints of their own. Comments don't count. */
export function rawColorsInSource(source: string): Array<string> {
  const found: Array<string> = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node)
    ) {
      found.push(...(node.text.match(palette) ?? []));
      found.push(...(node.text.match(literal) ?? []));
      found.push(...(node.text.match(ownTint) ?? []));
      // Prose may say "red"; a lone word or a class's [value] means the color.
      const values = /^\w+$/.test(node.text)
        ? [node.text]
        : (node.text.match(/\[[^\]]*\]/g) ?? []);
      found.push(...values.flatMap(namedColors));
    }
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      "source.tsx",
      source,
      ts.ScriptTarget.Latest,
      false,
      ts.ScriptKind.TSX,
    ),
  );
  return found;
}

/** Splits a stylesheet's colors into the list (custom properties holding a
 *  value) and strays (raw or palette colors anywhere else). */
export function stylesheetColors(css: string): {
  list: Array<{ name: string; value: string }>;
  strays: Array<string>;
} {
  const list: Array<{ name: string; value: string }> = [];
  const rest = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(
      /--color-([\w-]+):\s*([^;]+);/g,
      (declaration, name: string, value: string) => {
        if (value.match(literal)?.[0] !== value) return declaration;
        list.push({ name, value });
        return "";
      },
    );
  return {
    list,
    strays: [
      ...(rest.match(palette) ?? []),
      ...(rest.match(literal) ?? []),
      ...[...rest.matchAll(/:\s*([^;{}]+);/g)].flatMap(([, value]) =>
        namedColors(value ?? ""),
      ),
    ],
  };
}

/** Pairs that are the same value or look like it, by name. */
export function lookAlikes(
  list: Array<{ name: string; value: string }>,
): Array<string> {
  return list.flatMap((a, index) =>
    list
      .slice(index + 1)
      .filter((b) => distance(a.value, b.value) < LOOK_ALIKE)
      .map((b) => `${a.name} ~ ${b.name}`),
  );
}

/** The value behind `--name`, following names that point to another name. */
export function colorValue(css: string, name: string): string {
  const value = css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1];
  if (!value) throw new Error(`No color named ${name}`);
  const target = value.match(/^var\(--([\w-]+)\)$/)?.[1];
  return target ? colorValue(css, target) : value;
}

/** WCAG contrast ratio of two opaque colors, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [low, high] = [a, b]
    .map((value) => {
      const [red, green, blue] = linearRgb(value);
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

function distance(a: string, b: string): number {
  const from = okLab(a);
  const to = okLab(b);
  return Math.hypot(...from.map((channel, i) => channel - (to[i] ?? 0)));
}

function linearRgb(value: string): [number, number, number] {
  const color = Bun.color(value, "{rgb}");
  if (!color) throw new Error(`Not a color: ${value}`);
  return [color.r, color.g, color.b].map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}

/** https://bottosson.github.io/posts/oklab/ */
function okLab(value: string): [number, number, number] {
  const [r, g, b] = linearRgb(value);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
