/**
 * A panel that pops up over the page until dismissed. It knows neither what
 * opened it nor what it holds: its opener says where it goes, mounts it to
 * open it, and unmounts it in `onClosed`.
 *
 * It is a modal dialog, which gives most of the behavior: Escape closes it,
 * it draws above everything, and nothing behind it, the ebook's frame
 * included, gets a tap or a key. Its backdrop is clear, so the page stays
 * readable. A `<form method="dialog">` inside closes it on submit.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";

/** Where a panel's corner goes, from the window's edges, in px: it holds when
 *  the window is resized. */
export type PopupCorner = Pick<CSSProperties, "top" | "right" | "left">;

interface PopupPanelProps {
  /** Its accessible name. */
  label: string;
  corner: PopupCorner;
  /** What opened it; it gets the focus back. */
  openerRef: RefObject<HTMLElement | null>;
  /** Its size and layout. */
  className: string;
  /** Closed, by Escape, a tap outside or a form inside. */
  onClosed: () => void;
  /** A key pressed while it is open; the page behind never gets it. */
  onKey?: (event: KeyboardEvent) => void;
  children: ReactNode;
}

export function PopupPanel({
  label,
  corner,
  openerRef,
  className,
  onClosed,
  onKey,
  children,
}: PopupPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });

  useLayoutEffect(() => {
    dialogRef.current?.showModal();
    // The panel, not its first control: Space must not press one unasked.
    panelRef.current?.focus();
    // Keys act on the panel only: the player listens on the window for the
    // arrows and Space.
    const keepKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      onKeyRef.current?.(event);
    };
    window.addEventListener("keydown", keepKey, true);
    return () => window.removeEventListener("keydown", keepKey, true);
  }, []);

  const onClose = () => {
    onClosed();
    // Explicit: Safari doesn't focus a clicked button, so the dialog has
    // nothing to give the focus back to.
    openerRef.current?.focus();
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-label={label}
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none bg-transparent backdrop:bg-transparent"
    >
      {/* Catches the tap outside, the opener's own place included. A drag that
          ends out here clicks the dialog, not this, so it doesn't close. */}
      <div
        className="absolute inset-0"
        onClick={() => dialogRef.current?.close()}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        style={corner}
        className={`absolute overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface text-sm text-quiet shadow-xl outline-none ${className}`}
      >
        {children}
      </div>
    </dialog>
  );
}
