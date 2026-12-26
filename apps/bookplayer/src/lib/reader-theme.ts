/**
 * The reading theme outside the reader: the ebook colors it stands for
 * (`readEbookColors`), and the two names it is stored and expressed under, in one place
 * because three parties must agree on them exactly and none of them can import
 * the others' internals: the pre-hydration script in `routes/__root.tsx`, the
 * CSS in `styles.css`, and `setReaderTheme` in `reader-settings.ts`.
 *
 * Changing either value means changing `styles.css` in the same commit — the
 * selector there is a string literal the type system cannot check.
 */

/** `default` is the book's own CSS with nothing injected (Book in the settings
 *  panel); `light` and `dark` override its colors and font. */
export type ThemeName = "default" | "light" | "dark";

export const THEME_NAMES: ReadonlyArray<ThemeName> = [
  "default",
  "light",
  "dark",
];

/** localStorage key holding `"default" | "light" | "dark"`. Global, not
 *  per-book: a reading preference belongs to the reader, not the book. */
export const READER_THEME_KEY = "bookplayer:reader-theme";

/** Attribute set on <html> before first paint; selects the
 *  theme's `--ebook-*` colors. */
export const READER_THEME_ATTR = "data-reader-theme";

/** The ebook's page and text color under a reading theme, read from the color
 *  list in `styles.css`: the ebook's iframe can't see that stylesheet, so the
 *  reader injects the values. A hidden probe element carries the theme's
 *  attribute, so any theme can be read whichever one is on. */
export function readEbookColors(theme: "light" | "dark"): {
  page: string;
  text: string;
} {
  const probe = document.createElement("div");
  probe.hidden = true;
  probe.setAttribute(READER_THEME_ATTR, theme);
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const page = style.getPropertyValue("--ebook-page").trim();
  const text = style.getPropertyValue("--ebook-text").trim();
  probe.remove();
  return { page, text };
}
