/**
 * Histogram of the lab: one group of bars per label, one bar per series, each
 * with its number. Plain boxes rather than a drawing, so that the text keeps
 * its size at any width; where it doesn't fit, it scrolls like LabTable.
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
}

export function Histogram({
  title,
  labels,
  series,
  format = String,
}: {
  title: string;
  labels: ReadonlyArray<string>;
  series: ReadonlyArray<HistogramSeries>;
  /** How numbers on bars and axis are written. */
  format?: (value: number) => string;
}) {
  const top = axisTop(Math.max(0, ...series.flatMap(({ values }) => values)));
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
            {[0, top / 2, top].map((tick) => (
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
              {labels.map((label, i) => (
                <div
                  key={label}
                  className="flex flex-1 items-end justify-center gap-px px-[0.8%]"
                >
                  {series.map(({ label: name, color, values }) => (
                    <Bar
                      key={name}
                      value={values[i] ?? 0}
                      top={top}
                      color={color}
                      format={format}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="ml-11 flex pt-1 text-center">
            {labels.map((label) => (
              <span key={label} className="flex-1">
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
  value,
  top,
  color,
  format,
}: {
  value: number;
  top: number;
  color: string;
  format: (value: number) => string;
}) {
  return (
    <div
      className={`relative max-w-8 flex-1 ${color}`}
      style={{ height: `${(value / top) * 100}%` }}
    >
      {value > 0 && (
        <span className="absolute bottom-full left-1/2 -translate-x-1/2 text-[10px]">
          {format(value)}
        </span>
      )}
    </div>
  );
}
