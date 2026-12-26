/**
 * Board 0 · Construction: the settled logo on a large tile with its guides
 * (pilcrow top, bowl centre, arc centre, stem midpoint, tile centre,
 * baseline) and a readout of the values that place them. Claude Design's
 * "Construction · 1a", drawn from `drawLogo` and `placeOnTile`. On a dark card,
 * where the guides' colors read well.
 */
import {
  ARC,
  FIT_DEFAULTS,
  LOGO_WIDTH_ON_TILE_RATIO,
  LOGO_DEFAULTS,
  PILCROW,
  TILE_SIZE,
  drawLogo,
  placeOnTile,
  round,
} from "@prosodio/logo/construction";
import { TILE_SCHEMES, tileStyle } from "@prosodio/logo";

import { Board, Card, MONO } from "./board";

export function ConstructionBoard() {
  return (
    <Board number={0} title="Construction">
      <Card dark className="flex flex-wrap items-start gap-12 p-10">
        <div
          className="relative max-w-full flex-none"
          style={{ width: 600, height: SIZE }}
        >
          <div
            className="absolute top-0 left-0"
            style={{
              width: SIZE,
              height: SIZE,
              borderRadius: radius,
              background,
              boxShadow: EDGE,
            }}
          >
            <svg
              viewBox={`0 0 ${TILE_SIZE} ${TILE_SIZE}`}
              className="block h-full w-full"
            >
              <rect
                x={round(placement.x + placement.scale * left)}
                y={round(placement.y + placement.scale * top)}
                width={round(placement.scale * width)}
                height={round(placement.scale * height)}
                className="fill-none stroke-faint"
                style={{
                  strokeWidth: 0.25,
                  strokeDasharray: "1 1",
                }}
              />
              <g transform={placement.transform}>
                <path d={logo.pilcrow} style={{ fill: SEPIA }} />
                <path
                  d={logo.arcs}
                  style={{
                    fill: "none",
                    stroke: SEPIA,
                    strokeWidth: logo.arcStroke,
                    strokeLinecap: "round",
                  }}
                />
              </g>
              <circle cx="50" cy="50" r=".9" className="fill-error" />
            </svg>
          </div>
          {placedGuides.map((guide) => (
            <div key={guide.label} className={guide.color}>
              <div
                className="absolute left-0 max-w-full border-t border-dashed border-current"
                style={{
                  width: 600,
                  top: guide.lineTop,
                }}
              />
              <div
                className="absolute bg-page px-1 text-[11px] leading-4 whitespace-nowrap"
                style={{
                  left: SIZE + 16,
                  top: guide.labelTop,
                  fontFamily: MONO,
                }}
              >
                {guide.label}
              </div>
            </div>
          ))}
        </div>
        <div className="flex max-w-[420px] flex-[1_1_280px] flex-col gap-3.5">
          {readout.map(({ k, v }) => (
            <div
              key={k}
              className="grid gap-3 border-b border-border pb-3 text-[13px] leading-snug"
              style={{ gridTemplateColumns: "150px minmax(0,1fr)" }}
            >
              <div className="text-quiet">{k}</div>
              <div>{v}</div>
            </div>
          ))}
          <p className="m-0 text-xs leading-normal text-quiet">
            u = construction unit; pilcrow cap height {PILCROW.height}u, stem{" "}
            {PILCROW.stem}u. Red dot is the tile&apos;s geometric centre; the
            dashed box is the logo&apos;s box after optical offset.
          </p>
        </div>
      </Card>
    </Board>
  );
}

/** The tile's side, px. */
const SIZE = 420;
/** px per tile unit. */
const PX = SIZE / TILE_SIZE;
/** The lead tile, flat: sepia on cream, its corners, its edge. */
const { radius, background, color: SEPIA } = tileStyle(SIZE, "sepiaOnCream");
const EDGE = `0 0 0 1px ${TILE_SCHEMES.sepiaOnCream.edge}`;

const logo = drawLogo();
const placement = placeOnTile(logo);
const { left, top, right, bottom } = logo.box;
const width = right - left;
const height = bottom - top;

/** A height in u → tile units. */
const tileY = (u: number) => placement.y + placement.scale * u;

const guides = [
  { label: "pilcrow top · 0u", y: tileY(0), color: "text-faint" },
  {
    label: `bowl centre · ${PILCROW.bowl / 2}u`,
    y: tileY(PILCROW.bowl / 2),
    color: "text-primary",
  },
  {
    label: `arc centre · ${round(logo.arcCenter.y, 1)}u`,
    y: tileY(logo.arcCenter.y),
    color: "text-warning",
  },
  {
    label: `stem midpoint · ${PILCROW.height / 2}u`,
    y: tileY(PILCROW.height / 2),
    color: "text-faint",
  },
  { label: "tile centre", y: 50, color: "text-error" },
  {
    label: `baseline · ${PILCROW.height}u`,
    y: tileY(PILCROW.height),
    color: "text-faint",
  },
].sort((a, b) => a.y - b.y);

/** Each guide's line and its label, labels pushed down so none overlap. */
const placedGuides = (() => {
  let last = -99;
  return guides.map((guide) => {
    const lineTop = guide.y * PX;
    const labelTop = Math.max(lineTop - 8, last + 17);
    last = labelTop;
    return { ...guide, lineTop, labelTop };
  });
})();

const { arcCount, arcHeight, arcGap, arcWeight, arcSweep } = LOGO_DEFAULTS;

const readout = [
  {
    k: "Arc centre",
    v: `${round(logo.arcCenter.y, 1)}u: ${Math.round(arcHeight * 100)}% of the way from stem midpoint (${PILCROW.height / 2}u) to bowl centre (${PILCROW.bowl / 2}u)`,
  },
  {
    k: "Gap to first arc",
    v: `${arcGap}u, ${round(arcGap / PILCROW.stem)}× stem`,
  },
  {
    k: "Arc stroke",
    v: `${round(logo.arcStroke, 1)}u, ${arcWeight}× stem; arc spacing ${ARC.spacing}× stroke`,
  },
  { k: "Arcs", v: `${arcCount}, sweep ±${arcSweep}°` },
  {
    k: "Logo size",
    v: `${round(width, 1)} × ${round(height, 1)}u (${round(width / height)} : 1)`,
  },
  {
    k: "Logo width on a tile",
    v: `${LOGO_WIDTH_ON_TILE_RATIO} × tile width (LOGO_WIDTH_ON_TILE_RATIO)`,
  },
  {
    k: "Optical offset",
    v: `${FIT_DEFAULTS.opticalY}% down, ${FIT_DEFAULTS.opticalX}% right of geometric centre`,
  },
];
