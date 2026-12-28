/**
 * The alignment list page's data: the last full run's results, and the run
 * that may be under way, asked again every second while it is. The run belongs
 * to the server, so it goes on when the page is closed, and another page shows
 * the same one.
 */
import { useCallback, useEffect, useState } from "react";

import type { RunResults } from "@prosodio/align/evaluation";
import type { AlignmentRun, AlignmentRunStatus } from "./alignment-run.ts";

export interface AlignmentRunView {
  /** undefined until the server has answered. */
  status?: AlignmentRunStatus;
  /** null: there has been no full run. */
  results?: RunResults | null;
  /** Why the results can't be shown. */
  resultsError?: string;
  /** Why the server's last answer is missing; asked again until it answers. */
  problem?: string;
  /** Why the last "run all" didn't start. */
  startProblem?: string;
  /** Start of a run this browser saw under way, that never completed, on a
   * server that has restarted since. */
  interruptedAt?: string;
  start: () => void;
}

const POLL_MS = 1000;

export function useAlignmentRun(): AlignmentRunView {
  const [view, setView] = useState<Omit<AlignmentRunView, "start">>({});
  // One more to ask the server at once: when "run all" is clicked, and when the
  // page is looked at again, since another page or the CLI may have run it.
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    const askAgain = () => {
      if (!document.hidden) setAsked((count) => count + 1);
    };
    document.addEventListener("visibilitychange", askAgain);
    return () => document.removeEventListener("visibilitychange", askAgain);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resultsShown = false;

    const poll = async () => {
      let again = true;
      try {
        const status = await fetchStatus("GET", signal);
        const running = status.run?.status === "running";
        // The results only change when a run ends.
        const results =
          resultsShown && running ? undefined : await fetchResults(signal);
        resultsShown = true;
        again = running;
        if (signal.aborted) return;
        const interruptedAt = trackRun(status.run, results?.results);
        setView((shown) => ({
          ...shown,
          ...results,
          status,
          interruptedAt,
          problem: undefined,
        }));
      } catch (error) {
        if (signal.aborted) return;
        setView((shown) => ({ ...shown, problem: messageOf(error) }));
      }
      if (again) timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [asked]);

  const start = useCallback(() => {
    // Refused when another page has started one: then this page shows that one.
    const settle = (startProblem?: string) => {
      setView((shown) => ({ ...shown, startProblem }));
      setAsked((count) => count + 1);
    };
    fetchStatus("POST").then(
      () => settle(),
      (error: unknown) => settle(messageOf(error)),
    );
  }, []);

  return { ...view, start };
}

async function fetchStatus(
  method: "GET" | "POST",
  signal?: AbortSignal,
): Promise<AlignmentRunStatus> {
  const response = await ask("/api/lab/alignment-run", { method, signal });
  if (!response.ok && response.status !== 409) {
    throw new Error(`The server answered with an error (${response.status}).`);
  }
  return (await response.json()) as AlignmentRunStatus;
}

async function fetchResults(
  signal: AbortSignal,
): Promise<Pick<AlignmentRunView, "results" | "resultsError">> {
  const response = await ask("/api/lab/alignment-results", { signal });
  const body: unknown = await response.json();
  if (response.ok) {
    return { results: body as RunResults | null, resultsError: undefined };
  }
  const { error } = body as { error: { message: string } };
  return { results: undefined, resultsError: error.message };
}

async function ask(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    throw new Error("The server doesn’t answer.", { cause: error });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// A RUN THE SERVER NO LONGER KNOWS

/** Start of the run last seen under way. The server forgets its runs when it
 * restarts, and the dev server then reloads the page as well. */
const SEEN_RUN_KEY = "bookplayer:alignment-run";

function trackRun(
  run: AlignmentRun | null,
  results: RunResults | null | undefined,
): string | undefined {
  try {
    if (run?.status === "running") {
      localStorage.setItem(SEEN_RUN_KEY, run.startedAt);
      return undefined;
    }
    const seen = localStorage.getItem(SEEN_RUN_KEY);
    if (seen === null) return undefined;
    if (wasInterrupted(seen, run, results?.date)) return seen;
    localStorage.removeItem(SEEN_RUN_KEY);
  } catch {
    /* without storage the page only misses this note */
  }
  return undefined;
}

/** Whether the run seen under way ended without the server knowing how, and no
 * full run has been completed since. */
export function wasInterrupted(
  seenStartedAt: string,
  run: AlignmentRun | null,
  resultsDate: string | undefined,
): boolean {
  if (run && run.startedAt >= seenStartedAt) return false;
  return resultsDate === undefined || resultsDate < seenStartedAt;
}
