/** The settings panel's Audio group in local mode, where Bookplayer plays the
 *  audio itself: skips, speed and volume. Play is on the bottom bar. */
import { FastForward, RotateCcw, RotateCw, Volume2 } from "lucide-react";

import {
  SettingsGroup,
  SliderRow,
  StepperRow,
} from "#/components/settings/rows";
import { canStepRate, formatRate } from "#/lib/rate";

/** In the order they show. */
const SKIPS = [
  { sec: -300, label: "5m" },
  { sec: -60, label: "1m" },
  { sec: -15, label: "15s" },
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
        {SKIPS.map(({ sec, label }) => (
          <SkipButton
            key={sec}
            back={sec < 0}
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
  back,
  label,
  onPress,
}: {
  back: boolean;
  label: string;
  onPress: () => void;
}) {
  const Icon = back ? RotateCcw : RotateCw;
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-w-10 touch-manipulation flex-col items-center gap-0.5 rounded px-2 py-1 transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus"
      aria-label={`Skip ${back ? "back" : "forward"} ${label}`}
    >
      <Icon className="h-4 w-4" aria-hidden />
      <span className="text-[11px] tabular-nums">{label}</span>
    </button>
  );
}
