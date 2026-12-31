/**
 * Histogram of the lab: per label one group of bars side by side, each with its
 * number, or one stack. Bars of a series with `onSelect` are buttons. Plain
 * boxes rather than a drawing, so that the text keeps its size at any width;
 * where it doesn't fit, it scrolls like LabTable.
 */

import { axisTop } from "./axis-top.ts";

export interface HistogramSeries {
  label: string;
  /** What the legend says of the whole series, like its total. */
  total?: string;
  /** Background class of its bars. */
  color: string;
  /** One number per label. */
  values: ReadonlyArray<number>;
  /** Makes its bars clickable. */
  onSelect?: (bar: number) => void;
  /** The bar that is on. */
  selected?: number;
}

export function Histogram({
  title,
  labels,
  series,
  format = String,
  stacked,
}: {
  title: string;
  /** Empty for a bar without one. */
  labels: ReadonlyArray<string>;
  series: ReadonlyArray<HistogramSeries>;
  /** How numbers on bars and axis are written. */
  format?: (value: number) => string;
  /** One stack per label, the first series at the bottom. For many narrow
   * bars: their numbers are in a tooltip. */
  stacked?: {
    /** Lines of the axis, from 0 to its top. */
    axis: ReadonlyArray<number>;
    describe: (bar: number) => string;
  };
}) {
  const highest = Math.max(0, ...series.flatMap(({ values }) => values));
  const top = stacked ? stacked.axis.at(-1)! : axisTop(highest);
  return (
    <section className="min-w-0 text-xs tabular-nums text-quiet">
      <div className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-medium text-content">{title}</h2>
        {series.map(({ label, total, color }) => (
          <span key={label}>
            <i className={`mr-1.5 inline-block size-2 ${color}`} />
            {label}
            {total !== undefined && ` · ${total}`}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[540px] pt-5">
          <div className="relative ml-11 h-[120px]">
            {(stacked?.axis ?? [0, top / 2, top]).map((tick) => (
              <div
                key={tick}
                className="absolute inset-x-0 border-t border-border"
                style={{ bottom: `${(tick / top) * 100}%` }}
              >
                <span className="absolute right-full -translate-y-1/2 pr-1.5">
                  {format(tick)}
                </span>
              </div>
            ))}
            <div className="absolute inset-0 flex">
              {labels.map((label, bar) => (
                <div
                  key={bar}
                  title={stacked?.describe(bar)}
                  className={`flex flex-1 ${
                    stacked
                      ? "flex-col-reverse px-[0.5px]"
                      : "items-end justify-center gap-px px-[0.8%]"
                  }`}
                >
                  {series.map((one) => {
                    const value = one.values[bar] ?? 0;
                    return (
                      <Bar
                        key={one.label}
                        className={`${one.color} ${stacked ? "" : "max-w-8 flex-1"}`}
                        height={`${(value / top) * 100}%`}
                        name={
                          stacked?.describe(bar) ??
                          `${label}, ${one.label}: ${format(value)}`
                        }
                        number={
                          stacked || value === 0 ? undefined : format(value)
                        }
                        selected={one.selected === bar}
                        onSelect={
                          one.onSelect && value > 0
                            ? () => one.onSelect!(bar)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="ml-11 flex pt-1 text-center">
            {labels.map((label, bar) => (
              // No width of its own, so a long label doesn't push its bar.
              <span key={bar} className="w-0 flex-1 whitespace-nowrap">
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Bar({
  className,
  height,
  name,
  number,
  selected,
  onSelect,
}: {
  className: string;
  height: string;
  /** What a button is called. */
  name: string;
  /** Written above the bar. */
  number: string | undefined;
  selected: boolean;
  onSelect: (() => void) | undefined;
}) {
  const box = `relative block ${className}`;
  const text = number !== undefined && (
    <span className="absolute bottom-full left-1/2 -translate-x-1/2 text-[10px]">
      {number}
    </span>
  );
  if (!onSelect) {
    return (
      <div className={box} style={{ height }}>
        {text}
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      onClick={onSelect}
      // Down over the labels too, or a low bar would be hard to hit.
      className={`${box} cursor-pointer after:absolute after:inset-x-0 after:top-0 after:-bottom-5 ${
        selected
          ? "z-10 outline-2 outline-primary"
          : "hover:outline hover:outline-content"
      }`}
      style={{ height }}
    >
      {text}
    </button>
  );
}
