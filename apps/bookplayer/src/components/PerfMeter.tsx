/**
 * Performance meter readout, on a line of its own in the top bar, outside the
 * ebook panel it measures, so its own repaints don't land in the measured area.
 * Shown only while its switch in the settings panel is on; hiding it stops all
 * measuring.
 *
 * One row: the last few seconds. ▶ starts a timed run: it measures for
 * RUN_MS, showing only a countdown (reading the log mid-run would add work to
 * what is measured), then sends the run's one-line summary to the dev
 * server, which prints it in its terminal. Press play first, then ▶. Nothing
 * to copy on the measuring device.
 */

import { useEffect, useRef, useState } from "react";

import { formatRow } from "#/lib/perf-meter";
import { perfMeterOn, startPerfMeter } from "#/lib/perf-meter-runtime";
import type { PerfMeterHandle } from "#/lib/perf-meter-runtime";
import { useStore } from "#/lib/store";
import { reportPerf } from "#/server/perf";

const UPDATE_MS = 500;

/** A timed run: long enough to average over hundreds of word changes. */
const RUN_MS = 120_000;

type RunState =
  | { kind: "idle" }
  | { kind: "running"; endsAt: number }
  | { kind: "sent" }
  | { kind: "failed" };

export function PerfMeter() {
  return useStore(perfMeterOn) ? <Readout /> : null;
}

function Readout() {
  const [meter, setMeter] = useState<PerfMeterHandle | null>(null);
  const [row, setRow] = useState("");
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const [now, setNow] = useState(0);
  const runTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    const handle = startPerfMeter();
    setMeter(handle);
    const id = setInterval(() => {
      setNow(Date.now());
      if (!runningRef.current) setRow(formatRow("5s", handle.read()));
    }, UPDATE_MS);
    return () => {
      clearInterval(id);
      if (runTimer.current) clearTimeout(runTimer.current);
      handle.stop();
    };
  }, []);

  const startRun = () => {
    if (!meter || run.kind === "running") return;
    meter.startRun();
    runningRef.current = true;
    setRun({ kind: "running", endsAt: Date.now() + RUN_MS });
    runTimer.current = setTimeout(() => {
      const line = meter.finishRun(RUN_MS);
      runningRef.current = false;
      reportPerf({ data: { line, device: navigator.userAgent } })
        .then(() => setRun({ kind: "sent" }))
        .catch(() => setRun({ kind: "failed" }));
    }, RUN_MS);
  };

  const runLabel =
    run.kind === "running"
      ? `⏺ ${Math.max(0, Math.ceil((run.endsAt - now) / 1000))}s`
      : run.kind === "sent"
        ? "▶ sent ✓"
        : run.kind === "failed"
          ? "▶ send failed"
          : `▶ ${RUN_MS / 1000}s`;

  return (
    <div className="mb-0.5 flex items-center justify-center gap-1 font-mono text-[10px] leading-tight tabular-nums text-quiet">
      <button
        type="button"
        onClick={startRun}
        disabled={run.kind === "running"}
        className="shrink-0 rounded border border-border bg-page px-1.5 py-0.5"
        aria-label="Performance meter: timed run, sent to the dev server"
      >
        {runLabel}
      </button>
      <span
        className="min-w-0 overflow-hidden text-ellipsis whitespace-pre rounded border border-border bg-page px-1.5 py-0.5"
        title="last 5 s: fps · dropped · highlight-to-frame p50/p95 · long-frame coverage (Chromium) · word trail copies"
      >
        {run.kind === "running" ? "measuring…" : row}
      </span>
    </div>
  );
}
