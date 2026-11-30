/**
 * Performance meter readout, centred in the top bar, outside the ebook panel
 * it measures, so its own repaints don't land in the measured area. Mounted
 * only while the gauge toggle in the reader toolbar is on; unmounting stops
 * all measuring.
 *
 * One row: the last few seconds. ▶ starts a timed run: it measures for
 * RUN_MS (a second row shows the run so far), then sends the run's one-line
 * summary to the dev server, which prints it in its terminal. Press play
 * first, then ▶. Nothing to copy on the measuring device.
 */
import { useEffect, useRef, useState } from "react";

import { formatRow } from "#/lib/perf-meter";
import { startPerfMeter } from "#/lib/perf-meter-runtime";
import type { PerfMeterHandle } from "#/lib/perf-meter-runtime";
import { reportPerf } from "#/server/perf";

const UPDATE_MS = 500;

/** A timed run: the 2-minute measurement in #49. */
const RUN_MS = 120_000;

type RunState =
  | { kind: "idle" }
  | { kind: "running"; endsAt: number }
  | { kind: "sent" }
  | { kind: "failed" };

export function PerfMeter() {
  const [meter, setMeter] = useState<PerfMeterHandle | null>(null);
  const [rows, setRows] = useState<[string, string | null]>(["", null]);
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const [now, setNow] = useState(0);
  const runTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handle = startPerfMeter();
    setMeter(handle);
    const id = setInterval(() => {
      const { rolling, run: runReadings } = handle.read();
      setRows([
        formatRow("5s", rolling),
        runReadings
          ? formatRow(
              `Σ${(runReadings.spanMs / 1000).toFixed(0)}s`,
              runReadings,
            )
          : null,
      ]);
      setNow(Date.now());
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
    setRun({ kind: "running", endsAt: Date.now() + RUN_MS });
    runTimer.current = setTimeout(() => {
      const line = meter.finishRun();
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
    <div className="pointer-events-none absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 font-mono text-[10px] leading-tight tabular-nums text-slate-300">
      <button
        type="button"
        onClick={startRun}
        disabled={run.kind === "running"}
        className="pointer-events-auto rounded border border-slate-600 bg-slate-900 px-1.5 py-0.5"
        aria-label="Performance meter: timed run, sent to the dev server"
      >
        {runLabel}
      </button>
      <span
        className="whitespace-pre rounded border border-slate-600 bg-slate-900 px-1.5 py-0.5"
        title="fps · dropped · highlight-to-frame p50/p95 · busy % (Chromium) · word trail copies"
      >
        {rows[0]}
        {rows[1] ? `\n${rows[1]}` : ""}
      </span>
    </div>
  );
}
