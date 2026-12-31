/**
 * The link toggle: a small disc on the bottom edge of the box it is put in,
 * which must be `relative` and end where the ebook does. Faint while linked;
 * prominent when unlinked, as the way back to the audio.
 *
 * It covers no text or control: above the edge it fits in the margin epub.js
 * keeps under the text (20 px), below it in the space the bottom bar and the
 * transcript panel's header keep over theirs, and it stays left of the bottom
 * bar's settings icon. A long list of search results draws over it.
 */

import { Link2, Link2Off } from "lucide-react";

interface LinkToggleProps {
  linked: boolean;
  onToggle: () => void;
}

export function LinkToggle({ linked, onToggle }: LinkToggleProps) {
  const Icon = linked ? Link2 : Link2Off;
  // Both the accessible name and the tooltip: what a click does.
  const label = linked
    ? "Unlink ebook from audio"
    : "Move ebook to audio position";
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`absolute -bottom-2 right-12 z-10 flex h-7 w-7 touch-manipulation items-center justify-center rounded-full border border-border bg-surface transition-colors hover:text-content outline-none focus-visible:ring-2 focus-visible:ring-focus ${
        linked ? "text-faint" : "text-primary"
      }`}
      aria-label={label}
      aria-pressed={linked}
      title={label}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
