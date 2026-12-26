/**
 * The bottom bar of the player, the same in both player modes: what plays and
 * at what rate at the left, the timelines (or a message in their place) in the
 * middle, and the settings icon last. It is given all three and doesn't know
 * the mode.
 *
 * Its height is fixed: a message giving way to two timelines must not resize
 * the ebook above it, which would lay out its pages again.
 */
import type { ReactNode } from "react";

import { SettingsPanel } from "#/components/settings/SettingsPanel";

interface BottomBarProps {
  /** At the left, never squeezed. */
  lead: ReactNode;
  /** The space between: `Timelines`, or one line of text. */
  children: ReactNode;
  /** The settings panel's groups, the same as the top bar's. */
  settings: ReactNode;
}

export function BottomBar({ lead, children, settings }: BottomBarProps) {
  return (
    <div
      className="flex h-16 shrink-0 items-center gap-3 whitespace-nowrap border-t border-border bg-surface px-4 text-sm tabular-nums text-quiet sm:gap-5 sm:text-base"
      data-testid="bottom-bar"
    >
      <div className="flex shrink-0 items-center gap-2">{lead}</div>
      <div className="min-w-0 flex-1">{children}</div>
      <SettingsPanel opens="up">{settings}</SettingsPanel>
    </div>
  );
}
