import { HERO_COLORS } from "@prosodio/logo";
import type { CSSProperties } from "react";

import { HERO_OPENINGS } from "./openings.ts";

/** Line height in em units for the ruled-paper effect. */
const LINE_HEIGHT = 1.75;
/** Staff line thickness in px. */
const LINE_WIDTH = 2;
/** Number of text lines. */
const NUM_LINES = 4;

/**
 * The hero logo: the pilcrow as clef at the head of a ruled page, with a
 * book's opening lines justified on the staff. Ported from the bun-one
 * prototype (`Logo.tsx` `LogoHero`, through `fa86449be`): staff lines via a
 * repeating gradient clipped by the outer box, five visible (one at the top,
 * one after each text line).
 *
 * Deliberate "physical paper" colors, independent of the page it sits on:
 * `HERO_COLORS` (@prosodio/logo), its dark paper inside a `data-theme="dark"`
 * ancestor, the prototype's dark-mode switch. Passed as CSS variables, so
 * classes can make that switch.
 */
export function LogoHero({
  text = HERO_OPENINGS.nameOfTheWind.text,
}: {
  text?: string;
}) {
  return (
    // Outer box clips the gradient to exactly NUM_LINES rows + the top line
    // (4rem: the p-8 padding).
    // text-2xl: the flowing text; text-[8rem]: the pilcrow clef.
    <div
      className="w-full max-w-2xl overflow-hidden rounded-3xl bg-(--paper) p-8 text-2xl text-(--ink) shadow-xl in-data-[theme=dark]:bg-(--dark-paper) in-data-[theme=dark]:text-(--dark-ink)"
      style={
        {
          "--paper": HERO_COLORS.light.paper,
          "--ink": HERO_COLORS.light.ink,
          "--dark-paper": HERO_COLORS.dark.paper,
          "--dark-ink": HERO_COLORS.dark.ink,
          maxHeight: `calc(${LINE_HEIGHT}em * ${NUM_LINES} + ${LINE_WIDTH}px + 4rem)`,
        } as CSSProperties
      }
    >
      {/* Two stacked staff gradients, as in the prototype (the outer one
          always sepia; the inner one follows the text): together they set
          the lines' weight. */}
      <div
        className="flex items-stretch gap-4"
        style={{
          backgroundImage: `repeating-linear-gradient(
            to bottom,
            color-mix(in srgb, var(--ink) 30%, transparent) 0,
            color-mix(in srgb, var(--ink) 30%, transparent) ${LINE_WIDTH}px,
            transparent ${LINE_WIDTH}px,
            transparent ${LINE_HEIGHT}em
          )`,
        }}
      >
        <div
          className="flex grow items-stretch gap-4"
          style={{
            backgroundImage: `repeating-linear-gradient(
              to bottom,
              color-mix(in srgb, currentColor 30%, transparent) 0,
              color-mix(in srgb, currentColor 30%, transparent) ${LINE_WIDTH}px,
              transparent ${LINE_WIDTH}px,
              transparent ${LINE_HEIGHT}em
            )`,
            minHeight: `calc(${LINE_HEIGHT}em * ${NUM_LINES} + ${LINE_WIDTH}px)`,
          }}
        >
          {/* Pilcrow clef: fixed size, vertically centered, nudged up */}
          <span className="-mt-6 shrink-0 self-center font-sans text-[8rem] font-bold">
            ¶
          </span>

          <p
            className="line-clamp-4 grow font-serif text-justify italic opacity-90"
            style={{ lineHeight: LINE_HEIGHT, hyphens: "auto" }}
          >
            {text}
          </p>
        </div>
      </div>
    </div>
  );
}
