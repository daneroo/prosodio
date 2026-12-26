/**
 * The top bar, the same on every page: the logo as the link home, where you
 * are, then the page's actions on the right. It knows nothing about the page:
 * each page passes its own content.
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { LOCKUP, LOCKUP_COLORS } from "@prosodio/logo";
import { LogoLockup, LogoSM } from "@prosodio/logo-ui";

interface TopBarProps {
  /** Where you are; cut with "…" when too long. Without one, the app's name
   * stands beside the logo. */
  title?: ReactNode;
  /** Buttons and links, right-aligned, never squeezed by the title. */
  actions?: ReactNode;
  /** A second line under the first. */
  secondLine?: ReactNode;
}

export function TopBar({ title, actions, secondLine }: TopBarProps) {
  return (
    <header className="sticky top-0 z-10 shrink-0 border-b border-border bg-surface px-4 py-1.5">
      <div className="flex h-7 items-center gap-3">
        <Link
          to="/"
          aria-label="Prosodio home"
          className="shrink-0 focus-visible:ring-2 focus-visible:ring-focus"
        >
          {title ? (
            <LogoSM size={LOCKUP.size} style={{ color: LOCKUP_COLORS.logo }} />
          ) : (
            <LogoLockup heading />
          )}
        </Link>
        {title && (
          <h1 className="min-w-0 truncate text-sm font-medium text-quiet">
            {title}
          </h1>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
        </div>
      </div>
      {secondLine}
    </header>
  );
}
