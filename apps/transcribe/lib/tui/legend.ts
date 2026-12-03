/**
 * The legend: only the keys that work in the current view and state, dropping
 * the lowest-priority ones first when the pane is narrow.
 */
import { C, type Seg, s, segLen } from "./draw.tsx";
import type { ViewId } from "./views.tsx";

/** A legend entry: key, label, and drop priority (highest drops first). */
export type LegendItem = [key: string, label: string, priority: number];

export function legendItems({
  view,
  typing,
  confirming,
}: {
  view: ViewId;
  typing: boolean;
  confirming: boolean;
}): LegendItem[] {
  if (typing)
    return [
      ["⏎", "done", 0],
      ["Esc", "done", 0],
      ["⌫", "erase", 0],
    ];
  if (confirming)
    return [
      ["⏎", "yes", 0],
      ["Esc", "no", 0],
    ];
  const local: LegendItem[] =
    view === "untranscribed"
      ? [
          ["⏎", "queue/unqueue", 0],
          ["A", "add all", 1],
          ["/", "search", 1],
          ["e", "ebook", 2],
          ["o", "sort", 2],
          ["d", "duration", 4],
        ]
      : view === "queue"
        ? [["Del", "remove", 0]]
        : [];
  return [...local, ["Tab", "view", 1], ["q", "quit", 2]];
}

/** The legend, dropping the highest-priority-number items (last first) until
 * it fits `w`. */
export function legendSegs(items: LegendItem[], w: number): Seg[] {
  const build = () =>
    items.flatMap(([k, l]) => [s(` ${k}`, C.key, true), s(` ${l} `, C.dim)]);
  while (segLen(build()) > w && items.length > 1) {
    const worst = Math.max(...items.map((x) => x[2]));
    const last = items.findLastIndex((x) => x[2] === worst);
    items = items.filter((_, i) => i !== last);
  }
  return build();
}
