/**
 * The /lab/logo page's look, for every section: boards, each its own box with
 * a mono title that opens and closes it, their content in rounded cards (paper,
 * or dark to judge a logo on the app's page). The boards' own colors are the
 * app's list; the logo's come from @prosodio/logo.
 */

import type { CSSProperties, ReactNode } from "react";

export const MONO = "'JetBrains Mono',ui-monospace,monospace";

/**
 * One board: its own rounded box, its title the <summary> that opens and
 * closes it (numbered for the SM layers), then its cards.
 */
export function Board({
  number,
  title,
  open = true,
  children,
}: {
  number?: number;
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details
      open={open}
      className="rounded-lg bg-surface px-8 py-5 text-content"
    >
      <summary
        className="cursor-pointer text-xs tracking-[.06em] text-quiet uppercase"
        style={{ fontFamily: MONO }}
      >
        {number === undefined ? title : `Board ${number} · ${title}`}
      </summary>
      <div className="mt-6 mb-3 flex flex-col gap-6">{children}</div>
    </details>
  );
}

/**
 * A rounded card: paper, or `dark` (the app's page). `label` is its own
 * small heading, in a neutral color whatever color the content inherits
 * (`style.color`). `className` sets the layout and padding.
 */
export function Card({
  dark = false,
  label,
  className = "flex flex-col gap-7 px-10 py-8",
  style,
  dataTheme,
  children,
}: {
  dark?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** LogoHero reads `data-theme="dark"` for its dark paper. */
  dataTheme?: "dark";
  children: ReactNode;
}) {
  return (
    <div
      data-theme={dataTheme}
      className={`rounded-[20px] ${dark ? "bg-page text-content" : "bg-paper text-page"} ${className}`}
      style={style}
    >
      {label && (
        <div
          className={`text-[11px] ${dark ? "text-quiet" : "text-faint"}`}
          style={{ fontFamily: MONO }}
        >
          {label}
        </div>
      )}
      {children}
    </div>
  );
}
