/**
 * Book durations, probed in the background a few at a time, so the screen
 * never waits on ffprobe. The probe itself is the library's.
 */

import { useEffect, useMemo, useRef, useState } from "react";

/** Probes running at once. */
export const PROBE_CONCURRENCY = 4;

/** Seconds, or null when the probe failed. Missing: not probed yet. */
export type Durations = ReadonlyMap<string, number | null>;

type Probe = (path: string) => Promise<number | null>;

export interface Prober {
  /** Probe these paths next, in order, replacing what was wanted before.
   * Paths already probed or in flight are not probed again. */
  want(paths: readonly string[]): void;
  /** Start no more probes and report no more results. */
  stop(): void;
}

/** A pool of at most `concurrency` probes; a rejected probe counts as null. */
export function createProber(
  probe: Probe,
  onResult: (path: string, sec: number | null) => void,
  concurrency = PROBE_CONCURRENCY,
): Prober {
  let wanted: string[] = [];
  const inFlight = new Set<string>();
  const known = new Set<string>();
  let stopped = false;
  const pump = () => {
    while (!stopped && inFlight.size < concurrency && wanted.length) {
      const path = wanted.shift()!;
      if (known.has(path) || inFlight.has(path)) continue;
      inFlight.add(path);
      void Promise.resolve()
        .then(() => probe(path))
        .catch(() => null)
        .then((sec) => {
          inFlight.delete(path);
          known.add(path);
          if (stopped) return;
          onResult(path, sec);
          pump();
        });
    }
  };
  return {
    want(paths) {
      wanted = paths.filter((p) => !known.has(p) && !inFlight.has(p));
      pump();
    },
    stop() {
      stopped = true;
      wanted = [];
    },
  };
}

/** Durations of `paths`, probed while `enabled`; `pending` counts the paths
 * without a result yet (0 when disabled). */
export function useDurations(
  library: { probeDuration: Probe },
  paths: readonly string[],
  enabled: boolean,
): { durations: Durations; pending: number } {
  const [durations, setDurations] = useState<Durations>(() => new Map());
  const prober = useRef<Prober | null>(null);
  useEffect(() => {
    const p = createProber(
      (path) => library.probeDuration(path),
      (path, sec) => setDurations((m) => new Map(m).set(path, sec)),
    );
    prober.current = p;
    return () => p.stop();
  }, [library]);
  useEffect(() => {
    prober.current?.want(enabled ? paths : []);
  }, [enabled, paths]);
  const pending = useMemo(
    () => (enabled ? paths.filter((p) => !durations.has(p)).length : 0),
    [enabled, paths, durations],
  );
  return { durations, pending };
}
