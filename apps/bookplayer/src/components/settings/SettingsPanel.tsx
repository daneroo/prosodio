/**
 * The settings panel: an icon that opens one narrow column of settings beside
 * it. It is given its groups as content and knows neither the page it is on
 * nor what the settings are.
 *
 * It is a modal dialog, which gives most of the behavior: Escape closes it,
 * it draws above everything, and nothing behind it, the ebook's frame
 * included, gets a tap or a key. Its backdrop is clear, so a change to the
 * ebook shows as it is made.
 */
import { Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

/** Space between the icon and the panel, in px. */
const GAP = 8;

/** The panel's corner under the icon, from the window's top and right edges:
 *  both hold when the window is resized. */
interface Corner {
  top: number;
  right: number;
}

export function SettingsPanel({ children }: { children: ReactNode }) {
  const iconRef = useRef<HTMLButtonElement>(null);
  /** null while closed. */
  const [corner, setCorner] = useState<Corner | null>(null);

  const open = () => {
    const icon = iconRef.current?.getBoundingClientRect();
    if (!icon) return;
    setCorner({
      top: icon.bottom + GAP,
      right: document.documentElement.clientWidth - icon.right,
    });
  };
  const onClosed = () => {
    setCorner(null);
    // Explicit: Safari doesn't focus a clicked button, so the dialog has
    // nothing to give the focus back to.
    iconRef.current?.focus();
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
      {corner && (
        <OpenPanel corner={corner} onClosed={onClosed}>
          {children}
        </OpenPanel>
      )}
    </>
  );
}

function OpenPanel({
  corner,
  onClosed,
  children,
}: {
  corner: Corner;
  onClosed: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
    // The column, not its first control: Space must not press one unasked.
    columnRef.current?.focus();
    // Keys act on the panel's own controls only: the player listens on the
    // window for the arrows and Space.
    const keepKey = (event: KeyboardEvent) => event.stopPropagation();
    window.addEventListener("keydown", keepKey, true);
    return () => window.removeEventListener("keydown", keepKey, true);
  }, []);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClosed}
      aria-label="Settings"
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent backdrop:bg-transparent"
    >
      {/* Catches the tap outside, the icon's own place included. A drag that
          ends out here clicks the dialog, not this, so it doesn't close. */}
      <div
        className="absolute inset-0"
        onClick={() => dialogRef.current?.close()}
      />
      {/* On a phone, low enough to leave some of the ebook in view even when
          the transcript panel takes the lower half. */}
      <div
        ref={columnRef}
        tabIndex={-1}
        style={corner}
        className="absolute max-h-[35dvh] w-88 max-w-[calc(100vw-2rem)] divide-y divide-border overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface text-sm text-quiet shadow-xl outline-none sm:max-h-[80dvh]"
      >
        {children}
      </div>
    </dialog>
  );
}
