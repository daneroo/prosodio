import { describe, expect, test } from "bun:test";

import { createProber, PROBE_CONCURRENCY } from "./durations.ts";

/** A probe whose calls wait until the test settles them. */
function deferredProbe() {
  const calls: Array<{
    path: string;
    resolve: (sec: number | null) => void;
    reject: (e: Error) => void;
  }> = [];
  const probe = (path: string) =>
    new Promise<number | null>((resolve, reject) =>
      calls.push({ path, resolve, reject }),
    );
  return { calls, probe };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const paths = (n: number) => Array.from({ length: n }, (_, i) => `/b${i}`);

describe("createProber", () => {
  test("probes four at a time, in order, and reports each result", async () => {
    const { calls, probe } = deferredProbe();
    const results: Array<[string, number | null]> = [];
    const prober = createProber(probe, (p, sec) => results.push([p, sec]));
    prober.want(paths(6));
    await settle();
    expect(PROBE_CONCURRENCY).toBe(4);
    expect(calls.map((c) => c.path)).toEqual(["/b0", "/b1", "/b2", "/b3"]);

    calls[1]!.resolve(3600);
    await settle();
    expect(results).toEqual([["/b1", 3600]]);
    expect(calls.map((c) => c.path)).toEqual(paths(5));
  });

  test("a failed or rejected probe reports null", async () => {
    const { calls, probe } = deferredProbe();
    const results: Array<[string, number | null]> = [];
    const prober = createProber(probe, (p, sec) => results.push([p, sec]));
    prober.want(paths(2));
    await settle();
    calls[0]!.resolve(null);
    calls[1]!.reject(new Error("ffprobe failed"));
    await settle();
    expect(results).toEqual([
      ["/b0", null],
      ["/b1", null],
    ]);
  });

  test("a probe that throws reports null", async () => {
    const results: Array<[string, number | null]> = [];
    const prober = createProber(
      () => {
        throw new Error("boom");
      },
      (p, sec) => results.push([p, sec]),
    );
    prober.want(["/b0"]);
    await settle();
    expect(results).toEqual([["/b0", null]]);
  });

  test("want replaces the waiting paths and never probes a path twice", async () => {
    const { calls, probe } = deferredProbe();
    const prober = createProber(probe, () => {}, 1);
    prober.want(["/a", "/b", "/c"]);
    await settle();
    prober.want(["/c", "/a"]);
    calls[0]!.resolve(1);
    await settle();
    // "/a" was in flight, "/b" is no longer wanted
    expect(calls.map((c) => c.path)).toEqual(["/a", "/c"]);
    calls[1]!.resolve(1);
    await settle();
    prober.want(["/a", "/c"]);
    await settle();
    expect(calls).toHaveLength(2);
  });

  test("after stop, no more probes start and no results are reported", async () => {
    const { calls, probe } = deferredProbe();
    const results: string[] = [];
    const prober = createProber(probe, (p) => results.push(p), 1);
    prober.want(["/a", "/b"]);
    await settle();
    prober.stop();
    calls[0]!.resolve(1);
    await settle();
    expect(calls).toHaveLength(1);
    expect(results).toEqual([]);
  });
});
