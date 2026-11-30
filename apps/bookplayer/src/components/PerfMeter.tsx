/**
 * Performance meter readout (`?perf=1`): two dense rows in a corner of the
 * ebook panel, the last few seconds and everything since the last reset. Tap
 * to log and copy the cumulative one-liner and start over. The text updates
 * twice a second, not every frame, so the readout stays cheap.
 *
 * Absent from the page, and measuring nothing, without the URL parameter.
 */
import { useEffect, useState } from "react";

import { formatRow } from "#/lib/perf-meter";
import { perfRequested, startPerfMeter } from "#/lib/perf-meter-runtime";
import type { PerfMeterHandle } from "#/lib/perf-meter-runtime";

const UPDATE_MS = 500;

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

  useEffect(() => {
    const handle = startPerfMeter();
    setMeter(handle);
    const id = setInterval(() => {
      const { rolling, cumulative } = handle.read();
      setRows([
        formatRow("5s", rolling),
        formatRow(`Σ${(cumulative.spanMs / 1000).toFixed(0)}s`, cumulative),
      ]);
    }, UPDATE_MS);
    return () => {
      clearInterval(id);
      handle.stop();
    };
  }, []);

  return (
    <button
      type="button"
      onClick={() => {
        meter?.reset();
        setCopied(true);
        setTimeout(() => setCopied(false), 1000);
      }}
      className="absolute bottom-1 right-1 z-20 whitespace-pre rounded border border-slate-600 bg-slate-900/90 px-1.5 py-0.5 text-left font-mono text-[10px] leading-tight tabular-nums text-slate-300"
      title="Tap: log + copy the Σ summary, then reset. fps · dropped · highlight-to-frame p50/p95 · busy % (Chromium) · word trail copies"
      aria-label="Performance meter: tap to log and reset"
    >
      {rows[0]}
      {"\n"}
      {rows[1]}
      {copied ? "  ✓ logged, reset" : ""}
    </button>
  );
}
