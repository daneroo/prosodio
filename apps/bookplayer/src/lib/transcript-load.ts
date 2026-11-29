/**
 * Transcript load hook: owns one transcript server-function request for the
 * current book and reports its loading / ready / none / error state. Lives in
 * lib (not the strip component) so the transcript panel and the strip share
 * one request lifecycle; the lifecycle test runs under JSDOM.
 */
import { useEffect, useState } from "react";

import { fetchTranscript } from "#/server/library";
import type { TranscriptCue } from "#/lib/transcript";

export type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "none" }
  | { status: "ready"; cues: Array<TranscriptCue> };

export type TranscriptRequest = (options: {
  data: string;
  signal?: AbortSignal;
}) => Promise<{ cues: Array<TranscriptCue> | null }>;

/** Owns one transcript server-function request for the current book. */
export function useTranscriptLoad(
  bookId: string,
  request: TranscriptRequest = fetchTranscript,
): LoadState {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    setState({ status: "loading" });
    request({ data: bookId, signal: controller.signal })
      .then(({ cues }) => {
        if (cancelled) return;
        setState(cues ? { status: "ready", cues } : { status: "none" });
      })
      .catch((error: unknown) => {
        if (!cancelled && !controller.signal.aborted && !isAbortError(error)) {
          setState({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [bookId, request]);

  return state;
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  );
}
