/**
 * Performance meter readout (`?perf=1`): two dense rows in a corner of the
 * ebook panel, the last few seconds and everything since the last reset. Tap
 * the rows to log and copy the cumulative one-liner and start over. The text
 * updates twice a second, not every frame, so the readout stays cheap.
 *
 * ▶ starts a timed run: it resets, measures for RUN_MS, then sends the
 * cumulative one-liner to the dev server, which prints it in its terminal.
 * Press play first, then ▶. Nothing to copy on the measuring device.
 *
 * Absent from the page, and measuring nothing, without the URL parameter.
 */
import { useEffect, useRef, useState } from "react";

import { formatRow } from "#/lib/perf-meter";
import { perfRequested, startPerfMeter } from "#/lib/perf-meter-runtime";
import type { PerfMeterHandle } from "#/lib/perf-meter-runtime";
import { reportPerf } from "#/server/perf";

const UPDATE_MS = 500;

/** A timed run: the 2-minute A/B measurement in #49. */
const RUN_MS = 120_000;

type RunState =
  | { kind: "idle" }
  | { kind: "running"; endsAt: number }
  | { kind: "sent" }
  | { kind: "failed" };

export function PerfMeter() {
  // Read after mount: the server cannot see the URL's query.
  const [requested, setRequested] = useState(false);
  useEffect(() => setRequested(perfRequested()), []);
  return requested ? <PerfReadout /> : null;
}

function PerfReadout() {
  const [meter, setMeter] = useState<PerfMeterHandle | null>(null);
  const [rows, setRows] = useState<[string, string]>(["", ""]);
  const [copied, setCopied] = useState(false);
  const [run, setRun] = useState<RunState>({ kind: "idle" });
  const [now, setNow] = useState(0);
  const runTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handle = startPerfMeter();
    setMeter(handle);
    const id = setInterval(() => {
      const { rolling, cumulative } = handle.read();
      setRows([
        formatRow("5s", rolling),
        formatRow(`Σ${(cumulative.spanMs / 1000).toFixed(0)}s`, cumulative),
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
    meter.reset();
    setRun({ kind: "running", endsAt: Date.now() + RUN_MS });
    runTimer.current = setTimeout(() => {
      const line = meter.reset();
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
    <div className="absolute bottom-1 right-1 z-20 flex items-end gap-1 font-mono text-[10px] leading-tight tabular-nums text-slate-300">
      <button
        type="button"
        onClick={startRun}
        disabled={run.kind === "running"}
        className="rounded border border-slate-600 bg-slate-900/90 px-1.5 py-0.5"
        aria-label="Performance meter: timed run, sent to the dev server"
      >
        {runLabel}
      </button>
      <button
        type="button"
        onClick={() => {
          meter?.reset();
          setCopied(true);
          setTimeout(() => setCopied(false), 1000);
        }}
        className="whitespace-pre rounded border border-slate-600 bg-slate-900/90 px-1.5 py-0.5 text-left"
        title="Tap: log + copy the Σ summary, then reset. fps · dropped · highlight-to-frame p50/p95 · busy % (Chromium) · word trail copies"
        aria-label="Performance meter: tap to log and reset"
      >
        {rows[0]}
        {"\n"}
        {rows[1]}
        {copied ? "  ✓ logged, reset" : ""}
      </button>
    </div>
  );
}
