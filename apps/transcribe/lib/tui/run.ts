/**
 * The run box's contents: its border colour and title badge for the queue's
 * status, the done and failed counts, and its lines. Idle, it says how many
 * books wait and that `S` starts, or how to queue a book. While a book is
 * transcribed: its name and step, a bar, the percent, the step's elapsed time
 * and, once past 3%, the time left. Also the progress line that stands in for
 * the boxes when the pane is too small.
 */

import { C, type Seg, s } from "./draw.tsx";
import { alignRight, fit, formatHms, shortenName } from "./format.ts";
import type { RunProgress } from "./queue-run.ts";
import type { Queue, Status } from "./queue.ts";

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

/** The book's progress as shown: its step, the bar's percent, the percent
 * text (`…` until known) right-aligned in 4, and elapsed and left times. */
function progressOf(run: RunProgress, now: number) {
  const { step, percent } = run.progress;
  const elapsed = Math.max(0, now - run.stepStartedAt) / 1000;
  return {
    step,
    pct: percent ?? 0,
    shownPercent: alignRight(
      percent === null ? "…" : `${Math.floor(percent)}%`,
      4,
    ),
    elapsed,
    left: timeLeft(elapsed, percent),
  };
}

const boldName = (name: string, w: number) =>
  s(fit(shortenName(name, w), w), C.text, true);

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
  const { step, pct, shownPercent, elapsed, left } = progressOf(run, now);
  const tail = ` ${shownPercent}  ${formatHms(elapsed)}${left !== null ? ` · ~${formatHms(left)} left` : ""} `;
  if (rows === 1) {
    const barW = Math.max(6, Math.floor(inner * 0.2));
    const nameW = Math.max(8, inner - 2 - barW - tail.length);
    return [
      [
        s(" "),
        boldName(active.name, nameW),
        s(" "),
        ...bar(barW, pct),
        s(tail, C.text),
      ],
    ];
  }
  const nameW = Math.max(8, inner - 2 - STEP[step].length);
  return [
    [s(" "), boldName(active.name, nameW), s(STEP[step], C.dim)],
    [
      s(" "),
      ...bar(Math.max(4, inner - 1 - tail.length), pct),
      s(tail, C.text),
    ],
  ];
}

/** The step, as the progress line names it. */
const SHORT_STEP = { "to-wav": "to-wav 1/1", transcribe: "transcribe 1/1" };

/** The progress line, kept under "enlarge pane" when the pane is too small
 * for the boxes: the status badge, then what the queue waits for, or the
 * book's name, step, bar, percent, elapsed time and estimate. `w` wide. */
export function progressLine({
  queue,
  run,
  now,
  w,
}: {
  queue: Queue;
  run: RunProgress | null;
  now: number;
  w: number;
}): Seg[] {
  const badge = BADGE[queue.status];
  const { active } = queue;
  if (!active || !run) {
    const waiting = queue.waiting.length;
    const what =
      queue.status !== "stopped"
        ? "starting…"
        : waiting
          ? `${waiting} waiting · S to start`
          : "queue empty · add books with ⏎ or A";
    return [badge, s(" "), s(what, C.dim)];
  }
  const { step, pct, shownPercent, elapsed, left } = progressOf(run, now);
  const tail = ` ${shownPercent} ${formatHms(elapsed)}${left !== null ? ` ~${formatHms(left)}` : ""} `;
  const label = SHORT_STEP[step];
  // The badge and the percent and times always show; the name, the step and
  // the bar share what is left, the step going first, then the bar shrinking.
  const room = w - badge.t.length - 1 - tail.length;
  const fullBarW = Math.max(8, Math.min(30, Math.floor(w * 0.18)));
  const withLabel = room - fullBarW - label.length - 2 - 1 >= 10;
  const barW = withLabel ? fullBarW : Math.max(0, Math.min(8, room - 11));
  const nameW = Math.max(
    0,
    room - barW - (withLabel ? label.length + 2 : 1) - (withLabel ? 1 : 0),
  );
  return [
    badge,
    s(" "),
    ...(nameW ? [boldName(active.name, nameW)] : []),
    s(withLabel ? ` ${label} ` : " ", C.dim),
    ...bar(barW, pct),
    s(tail, C.text),
  ];
}
