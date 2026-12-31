/** The settings panel's Audio group in local mode, where Bookplayer plays the
 *  audio itself: skips, speed and volume. Play is on the bottom bar. */

import { FastForward, RotateCcw, RotateCw, Volume2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  SettingsGroup,
  SliderRow,
  StepperRow,
} from "#/components/settings/rows";
import { canStepRate, formatRate } from "#/lib/rate";

/** In the order they show. */
const SKIPS_BACK = [
  { sec: -300, label: "5m" },
  { sec: -60, label: "1m" },
  { sec: -15, label: "15s" },
];
const SKIPS_FORWARD = [
  { sec: 15, label: "15s" },
  { sec: 60, label: "1m" },
  { sec: 300, label: "5m" },
];

interface LocalAudioSettingsProps {
  speed: number;
  /** From 0 to 1. */
  volume: number;
  onSkip: (seconds: number) => void;
  onStepSpeed: (direction: 1 | -1) => void;
  onVolume: (volume: number) => void;
}

export function LocalAudioSettings({
  speed,
  volume,
  onSkip,
  onStepSpeed,
  onVolume,
}: LocalAudioSettingsProps) {
  return (
    <SettingsGroup title="Audio">
      <div className="flex min-h-10 items-center justify-between">
        {SKIPS_BACK.map(({ sec, label }) => (
          <SkipButton
            key={sec}
            icon={RotateCcw}
            name={`Skip back ${label}`}
            label={label}
            onPress={() => onSkip(sec)}
          />
        ))}
        <span aria-hidden className="h-6 w-px bg-border" />
        {SKIPS_FORWARD.map(({ sec, label }) => (
          <SkipButton
            key={sec}
            icon={RotateCw}
            name={`Skip forward ${label}`}
            label={label}
            onPress={() => onSkip(sec)}
          />
        ))}
      </div>
      <StepperRow
        icon={FastForward}
        name="Speed"
        value={formatRate(speed)}
        canStep={canStepRate(speed)}
        onStep={onStepSpeed}
      />
      <SliderRow
        icon={Volume2}
        name="Volume"
        value={volume}
        onChange={onVolume}
      />
    </SettingsGroup>
  );
}

function SkipButton({
  icon: Icon,
  name,
  label,
  onPress,
}: {
  icon: LucideIcon;
  /** Its accessible name. */
  name: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-w-10 touch-manipulation flex-col items-center gap-0.5 rounded px-2 py-1 transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus"
      aria-label={name}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="text-[11px] tabular-nums">{label}</span>
    </button>
  );
}
