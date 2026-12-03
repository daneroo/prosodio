/**
 * The run box's lines. Idle, it says how many books wait and that `S` starts,
 * or how to queue a book. The book being transcribed comes with #90.
 */
import { C, type Seg, s } from "./draw.tsx";

export function runLines({
  waiting,
  rows,
}: {
  waiting: number;
  rows: number;
}): Seg[][] {
  const what = waiting
    ? `${waiting} waiting · S to start`
    : "queue empty · ⏎ queues the selected book";
  return [
    [s(" "), s(what, C.dim)],
    ...Array.from({ length: rows - 1 }, () => []),
  ];
}
