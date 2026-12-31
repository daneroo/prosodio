/** @jsxImportSource @opentui/react */
/**
 * Drawing primitives of the transcribe TUI: the palette, styled text
 * segments, a one-row line and a rounded panel with a hand-drawn top edge.
 */

import { TextAttributes } from "@opentui/core";
import { TILE_SCHEMES } from "@prosodio/logo";
import type { ReactNode } from "react";

export const C = {
  text: "#c0caf5",
  dim: "#6b7089",
  faint: "#3b4261",
  accent: "#7aa2f7",
  key: "#ff9e64",
  green: "#9ece6a",
  yellow: "#e0af68",
  red: "#f7768e",
  bar: "#1f2335",
  raised: "#292e42",
  sel: "#2d3f76",
};

/** The logo's rust, for the pilcrow: the background of the logo's "midnight
 * on rust" scheme. Terminals take hex, so its oklch becomes hex here. */
export const LOGO_RUST = oklchToHex(TILE_SCHEMES.midnightOnRust.background);

function oklchToHex({ L, C, H }: { L: number; C: number; H: number }) {
  // Bun.color reads oklch lightness as a percentage only.
  const hex = Bun.color(`oklch(${L * 100}% ${C} ${H})`, "hex");
  if (!hex) throw new Error(`Cannot convert oklch(${L} ${C} ${H}) to hex`);
  return hex;
}

/** A run of text in one style. */
export interface Seg {
  t: string;
  fg?: string;
  bg?: string;
  b?: boolean;
}

export const s = (t: string, fg?: string, b?: boolean, bg?: string): Seg => ({
  t,
  fg,
  b,
  bg,
});

export const segLen = (segs: Seg[]) => segs.reduce((n, x) => n + x.t.length, 0);

/** One row of segments, padded to `width` when given (so `bg` fills it). */
export function Line({
  segs,
  bg,
  width,
}: {
  segs: Seg[];
  bg?: string;
  width?: number;
}) {
  const pad = width ? Math.max(0, width - segLen(segs)) : 0;
  return (
    <box height={1} backgroundColor={bg} flexShrink={0}>
      <text>
        {segs.map((x, i) => (
          <span
            key={i}
            fg={x.fg ?? C.text}
            bg={x.bg}
            attributes={x.b ? TextAttributes.BOLD : 0}
          >
            {x.t}
          </span>
        ))}
        {pad ? <span>{" ".repeat(pad)}</span> : null}
      </text>
    </box>
  );
}

/**
 * A rounded box whose top edge is drawn by hand, so its title can mix colors:
 * ╭─ title ───────── right ─╮
 */
export function Panel({
  width,
  height,
  color,
  title,
  right = [],
  children,
}: {
  width: number;
  height?: number;
  color: string;
  title: Seg[];
  right?: Seg[];
  children: ReactNode;
}) {
  const fill = Math.max(1, width - 4 - segLen(title) - segLen(right));
  return (
    <box flexDirection="column" width={width} height={height} flexShrink={0}>
      <Line
        segs={[
          s("╭─", color),
          ...title,
          s("─".repeat(fill), color),
          ...right,
          s("─╮", color),
        ]}
      />
      <box
        flexDirection="column"
        flexGrow={1}
        border={["left", "right", "bottom"]}
        borderStyle="rounded"
        borderColor={color}
      >
        {children}
      </box>
    </box>
  );
}
