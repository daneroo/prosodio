/**
 * The settings panel: an icon that opens one narrow column of settings beside
 * it. It is given its groups as content and knows neither the page it is on
 * nor what the settings are. A change to the ebook shows as it is made.
 */
import { Settings2 } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { PopupPanel } from "#/components/PopupPanel";
import type { PopupCorner } from "#/components/PopupPanel";

/** Space between the icon and the panel, in px. */
const GAP = 8;

export function SettingsPanel({ children }: { children: ReactNode }) {
  const iconRef = useRef<HTMLButtonElement>(null);
  /** null while closed. */
  const [corner, setCorner] = useState<PopupCorner | null>(null);

  const open = () => {
    const icon = iconRef.current?.getBoundingClientRect();
    if (!icon) return;
    setCorner({
      top: icon.bottom + GAP,
      right: document.documentElement.clientWidth - icon.right,
    });
  };

  return (
    <>
      <button
        ref={iconRef}
        type="button"
        onClick={open}
        className={`p-1 transition-colors hover:text-content focus-visible:ring-2 focus-visible:ring-focus ${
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
          corner={corner}
          openerRef={iconRef}
          onClosed={() => setCorner(null)}
          className="max-h-[35dvh] w-88 max-w-[calc(100vw-2rem)] divide-y divide-border sm:max-h-[80dvh]"
        >
          {children}
        </PopupPanel>
      )}
    </>
  );
}
