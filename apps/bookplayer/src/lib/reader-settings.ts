/**
 * The ebook settings: reading theme, font and trail persistence. This module
 * is their one owner: it stores them, for all books, and the settings panel
 * changes them here. An open reader listens and applies them to its book.
 */
import {
  READER_THEME_ATTR,
  READER_THEME_KEY,
  THEME_NAMES,
} from "#/lib/reader-theme";
import { createStore } from "#/lib/store";
import {
  TRAIL_PERSISTENCE_KEY,
  parseStoredTrailPersistence,
  stepTrailPersistence,
} from "#/lib/trail-persistence";
import type { ThemeName } from "#/lib/reader-theme";

/** Three system faces on macOS and iOS: no web font to load, so no reflow
 *  when one arrives. */
export type FontName = "iowan" | "charter" | "georgia";

export const FONT_NAMES: ReadonlyArray<FontName> = [
  "iowan",
  "charter",
  "georgia",
];

export const FONT_STACKS: Record<FontName, string> = {
  iowan: '"Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif',
  charter: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, serif',
  georgia: 'Georgia, "Nimbus Roman No9 L", serif',
};

export interface ReaderSettings {
  theme: ThemeName;
  /** Applied only under the light and dark themes. */
  font: FontName;
  /** 0: no word trail. */
  trailPersistenceMs: number;
}

const FONT_KEY = "bookplayer:reader-font";

/** The settings from their stored values; each unknown or missing one gets
 *  its default. */
export function parseStoredSettings(stored: {
  theme: string | null;
  font: string | null;
  trailPersistence: string | null;
}): ReaderSettings {
  return {
    theme: THEME_NAMES.find((name) => name === stored.theme) ?? "default",
    font: FONT_NAMES.find((name) => name === stored.font) ?? "iowan",
    trailPersistenceMs: parseStoredTrailPersistence(stored.trailPersistence),
  };
}

const DEFAULTS = parseStoredSettings({
  theme: null,
  font: null,
  trailPersistence: null,
});

function readStoredSettings(): ReaderSettings {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    return parseStoredSettings({
      theme: localStorage.getItem(READER_THEME_KEY),
      font: localStorage.getItem(FONT_KEY),
      trailPersistence: localStorage.getItem(TRAIL_PERSISTENCE_KEY),
    });
  } catch {
    return DEFAULTS;
  }
}

export const readerSettings = createStore(readStoredSettings());

export function setReaderTheme(theme: ThemeName): void {
  // The reader's surface behind the book follows this attribute, stamped
  // before the first paint by routes/__root.tsx; keep it in step.
  if (theme === "default") {
    document.documentElement.removeAttribute(READER_THEME_ATTR);
  } else {
    document.documentElement.setAttribute(READER_THEME_ATTR, theme);
  }
  change({ theme }, READER_THEME_KEY, theme);
}

export function setReaderFont(font: FontName): void {
  change({ font }, FONT_KEY, font);
}

export function stepReaderTrail(direction: 1 | -1): void {
  const trailPersistenceMs = stepTrailPersistence(
    readerSettings.get().trailPersistenceMs,
    direction,
  );
  change(
    { trailPersistenceMs },
    TRAIL_PERSISTENCE_KEY,
    String(trailPersistenceMs),
  );
}

function change(
  patch: Partial<ReaderSettings>,
  key: string,
  stored: string,
): void {
  readerSettings.set({ ...readerSettings.get(), ...patch });
  try {
    localStorage.setItem(key, stored);
  } catch {
    /* persistence is best-effort */
  }
}
