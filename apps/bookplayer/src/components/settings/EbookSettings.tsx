/** The settings panel's Ebook group: how every book reads, open or not. */

import {
  BookOpenText,
  Footprints,
  Microscope,
  Moon,
  Sun,
  Type,
} from "lucide-react";

import {
  ChoiceRow,
  LinkRow,
  SettingsGroup,
  StepperRow,
} from "#/components/settings/rows";
import type { Choice } from "#/components/settings/rows";
import {
  FONT_STACKS,
  readerSettings,
  setReaderFont,
  setReaderTheme,
  stepReaderTrail,
} from "#/lib/reader-settings";
import type { FontName } from "#/lib/reader-settings";
import type { ThemeName } from "#/lib/reader-theme";
import { useStore } from "#/lib/store";
import { MAX_TRAIL_PERSISTENCE_MS } from "#/lib/trail-persistence";

const THEMES: ReadonlyArray<Choice<ThemeName>> = [
  { value: "default", label: "Book", icon: BookOpenText },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

const FONTS: ReadonlyArray<Choice<FontName>> = [
  { value: "iowan", label: "Iowan", fontFamily: FONT_STACKS.iowan },
  { value: "charter", label: "Charter", fontFamily: FONT_STACKS.charter },
  { value: "georgia", label: "Georgia", fontFamily: FONT_STACKS.georgia },
];

/** `inspectBookId`: the book to offer its lab page for, in the player. */
export function EbookSettings({ inspectBookId }: { inspectBookId?: string }) {
  const { theme, font, trailPersistenceMs } = useStore(readerSettings);
  return (
    <SettingsGroup title="Ebook">
      <ChoiceRow
        icon={Moon}
        name="Theme"
        choices={THEMES}
        value={theme}
        onChange={setReaderTheme}
      />
      {/* The Book theme keeps the book's own font. */}
      <ChoiceRow
        icon={Type}
        name="Font"
        choices={FONTS}
        value={font}
        onChange={setReaderFont}
        disabled={theme === "default"}
      />
      <StepperRow
        icon={Footprints}
        name="Trail"
        value={trailPersistenceMs === 0 ? "off" : `${trailPersistenceMs} ms`}
        canStep={{
          down: trailPersistenceMs > 0,
          up: trailPersistenceMs < MAX_TRAIL_PERSISTENCE_MS,
        }}
        onStep={stepReaderTrail}
      />
      {inspectBookId && import.meta.env.DEV && (
        <LinkRow
          icon={Microscope}
          name="Inspect Book (lab)"
          href={`/lab/locate/${inspectBookId}`}
        />
      )}
    </SettingsGroup>
  );
}
