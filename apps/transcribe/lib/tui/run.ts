/**
 * The run box's contents: its border colour and title badge for the queue's
 * status, the done and failed counts, and its lines. Idle, it says how many
 * books wait and that `S` starts, or how to queue a book. While a book is
 * transcribed: its name and step, a bar, the percent, the step's elapsed time
 * and, once past 3%, the time left.
 */
import { C, type Seg, s } from "./draw.tsx";
import { alignRight, fit, formatHms, shortenName } from "./format.ts";
import type { Queue, Status } from "./queue.ts";
import type { RunProgress } from "./queue-run.ts";

/** The estimate of time left shows only past this percent. */
export const ESTIMATE_MIN_PERCENT = 3;

export const RUN_COLOR: Record<Status, string> = {
  running: C.green,
  stopping: C.yellow,
  stopped: C.faint,
};

const BADGE: Record<Status, Seg> = {
  running: s(" ▶ RUNNING ", C.bar, true, C.green),
  stopping: s(" ■ STOPPING ", C.bar, true, C.yellow),
  stopped: s(" ■ STOPPED ", C.text, true, C.faint),
};

export const runTitle = (status: Status): Seg[] => [
  s(" "),
  BADGE[status],
  s(" "),
];

export const runCounts = (q: Queue): Seg[] => [
  s(` done ${q.done} · failed ${q.failed.length} `, C.dim),
];

const STEP = {
  "to-wav": " converting to WAV 1/1",
  transcribe: " transcribing 1/1",
};

/** A progress bar `w` wide. */
function bar(w: number, percent: number): Seg[] {
  const full = Math.round((Math.max(0, w) * percent) / 100);
  return [
    s("━".repeat(full), C.accent),
    s("─".repeat(Math.max(0, w - full)), C.faint),
  ];
}

/** Seconds left at this pace, once past ESTIMATE_MIN_PERCENT. */
export function timeLeft(elapsedSec: number, percent: number | null) {
  return percent !== null && percent > ESTIMATE_MIN_PERCENT
    ? (elapsedSec * (100 - percent)) / percent
    : null;
}

export function runLines({
  queue,
  run,
  now,
  inner,
  rows,
}: {
  queue: Queue;
  run: RunProgress | null;
  now: number;
  /** Width inside the box's borders. */
  inner: number;
  rows: number;
}): Seg[][] {
  const { active } = queue;
  if (!active || !run) {
    const waiting = queue.waiting.length;
    const what = waiting
      ? `${waiting} waiting · S to start`
      : "queue empty · ⏎ queues the selected book";
    return [
      [s(" "), s(what, C.dim)],
      ...Array.from({ length: rows - 1 }, () => []),
    ];
  }
  const { step, percent } = run.progress;
  const pct = percent ?? 0;
  const elapsed = Math.max(0, now - run.stepStartedAt) / 1000;
  const left = timeLeft(elapsed, percent);
  const shownPercent = percent === null ? "…" : `${Math.floor(percent)}%`;
  const tail = ` ${alignRight(shownPercent, 4)}  ${formatHms(elapsed)}${left !== null ? ` · ~${formatHms(left)} left` : ""} `;
  const name = (w: number) =>
    s(fit(shortenName(active.name, w), w), C.text, true);
  if (rows === 1) {
    const barW = Math.max(6, Math.floor(inner * 0.2));
    const nameW = Math.max(8, inner - 2 - barW - tail.length);
    return [[s(" "), name(nameW), s(" "), ...bar(barW, pct), s(tail, C.text)]];
  }
  const nameW = Math.max(8, inner - 2 - STEP[step].length);
  return [
    [s(" "), name(nameW), s(STEP[step], C.dim)],
    [
      s(" "),
      ...bar(Math.max(4, inner - 1 - tail.length), pct),
      s(tail, C.text),
    ],
  ];
}
