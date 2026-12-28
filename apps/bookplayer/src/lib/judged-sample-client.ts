/**
 * The sample page's data, asked again every few seconds while the page is
 * looked at, and at once when it is looked at again: judges write their files
 * while it is open. A file caught half written is listed as a problem until the
 * next answer.
 */
import { useEffect, useState } from "react";

import { fetchJudgedSample } from "#/server/judged-sample";
import type { JudgedSample } from "./judged-sample.ts";
import { useAsked } from "./use-asked.ts";

const POLL_MS = 5000;

interface LastAnswer {
  sample?: JudgedSample;
  /** The draw it was asked for. */
  drawName?: string;
  /** Why there is no newer one. */
  problem?: string;
}

/** `sample` is undefined until the server has answered for this draw. */
export function useJudgedSample(
  drawName: string | undefined,
): Pick<LastAnswer, "sample" | "problem"> {
  const [last, setLast] = useState<LastAnswer>({});
  const [asked] = useAsked();

  useEffect(() => {
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const sample = await fetchJudgedSample({ data: drawName });
        if (ended) return;
        setLast({ sample, drawName });
      } catch (error) {
        if (ended) return;
        const why = error instanceof Error ? error.message : String(error);
        setLast((shown) => ({
          ...shown,
          problem: `No new answer from the server (${why}). Asking again.`,
        }));
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    return () => {
      ended = true;
      clearTimeout(timer);
    };
  }, [drawName, asked]);

  const { sample, problem } = last;
  const answers = last.drawName === drawName || sample?.draw?.name === drawName;
  return { problem, sample: answers ? sample : undefined };
}
