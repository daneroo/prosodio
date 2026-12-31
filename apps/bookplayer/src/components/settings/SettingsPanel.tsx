/**
 * The settings panel: an icon that opens one narrow column of settings beside
 * it. It is given its groups as content and knows neither the page it is on
 * nor what the settings are. A change to the ebook shows as it is made.
 *
 * The top bar's icon drops it down; the bottom bar's makes it rise, starting
 * at its last group, the one nearest that bar.
 */

import { Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { PopupPanel } from "#/components/PopupPanel";
import type { PopupPlace } from "#/components/PopupPanel";

/** Space between the icon and the panel, in px. */
const GAP = 8;

interface SettingsPanelProps {
  opens?: "down" | "up";
  children: ReactNode;
}

export function SettingsPanel({
  opens = "down",
  children,
}: SettingsPanelProps) {
  const iconRef = useRef<HTMLButtonElement>(null);
  const groupsRef = useRef<HTMLDivElement>(null);
  /** null while closed. */
  const [corner, setCorner] = useState<PopupPlace | null>(null);

  const open = () => {
    const icon = iconRef.current?.getBoundingClientRect();
    if (!icon) return;
    const { clientWidth, clientHeight } = document.documentElement;
    setCorner({
      right: clientWidth - icon.right,
      ...(opens === "down"
        ? { top: icon.bottom + GAP }
        : { bottom: clientHeight - icon.top + GAP }),
    });
  };

  // The panel, a child, has already opened: its layout effect runs first.
  useLayoutEffect(() => {
    if (corner && opens === "up") {
      groupsRef.current?.lastElementChild?.scrollIntoView({ block: "start" });
    }
  }, [corner, opens]);

  return (
    <>
      <button
        ref={iconRef}
        type="button"
        onClick={open}
        // In the bottom bar it is as tall as the bar, so the panel, which
        // opens a gap away from it, leaves the bar in view.
        className={`${opens === "up" ? "self-stretch" : ""} p-1 transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus ${
          corner ? "text-primary" : "text-quiet"
        }`}
        aria-label="Settings"
        aria-haspopup="dialog"
        aria-expanded={corner !== null}
        title="Settings"
      >
        <Settings2 className="h-4 w-4" />
      </button>
      {/* On a phone, low enough to leave some of the ebook in view even when
          the transcript panel takes the lower half. */}
      {corner && (
        <PopupPanel
          label="Settings"
          place={corner}
          openerRef={iconRef}
          onClosed={() => setCorner(null)}
          className="max-h-[35dvh] w-88 max-w-[calc(100vw-2rem)] sm:max-h-[80dvh]"
        >
          <div ref={groupsRef} className="divide-y divide-border">
            {children}
          </div>
        </PopupPanel>
      )}
    </>
  );
}
