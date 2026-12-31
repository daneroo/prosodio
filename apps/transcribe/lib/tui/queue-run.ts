/**
 * The transcription queue's run: the side effects beside the queue's pure
 * rules. It holds the queue, starts the next book's transcription whenever
 * the queue runs idle, aborts it on stop now, and keeps the book's progress
 * and the step's start time for the run box. Time comes from the dependency
 * object (`now`, `after`), so tests drive it.
 */

import { useEffect, useMemo, useRef, useState } from "react";

import type { TranscribeTuiDeps } from "./deps.ts";
import { useLatest } from "./latest.ts";
import type { Book } from "./library.ts";
import {
  advance,
  EMPTY_QUEUE,
  finish,
  type Pressed,
  pressS,
  type Queue,
} from "./queue.ts";
import {
  type BookRun,
  BookRunError,
  type Progress,
} from "./transcribe-book.ts";

/** The run box refreshes elapsed time this often. */
export const RUN_TICK_MS = 1000;

/** The book being transcribed: its progress, and when its step started. */
export interface RunProgress {
  progress: Progress;
  stepStartedAt: number;
}

/** How a book's run ended, for the screen. */
export type BookEnd =
  | { ok: true; run: BookRun }
  | { ok: false; workDir: string };

export function useQueueRun(
  deps: TranscribeTuiDeps,
  onEnd: (book: Book, end: BookEnd) => void,
) {
  const [queue, setQueue, getQueue] = useLatest<Queue>(EMPTY_QUEUE);
  const [run, setRun] = useState<RunProgress | null>(null);
  const inflight = useRef<AbortController | null>(null);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  const actions = useMemo(() => {
    /** Change the queue, let a running queue take its next book, then start
     * or abort runs to match. Returns the new queue. */
    function update(change: (q: Queue) => Queue): Queue {
      const prev = getQueue();
      const next = setQueue((q) => advance(change(q)));
      if (prev.active && prev.active !== next.active && inflight.current) {
        inflight.current.abort();
        inflight.current = null;
        setRun(null);
      }
      if (next.active && next.active !== prev.active) start(next.active);
      return next;
    }

    function start(book: Book) {
      const ctl = new AbortController();
      inflight.current = ctl;
      setRun({
        progress: { step: "to-wav", percent: 0 },
        stepStartedAt: deps.now(),
      });
      const end = (e: BookEnd) => {
        if (inflight.current !== ctl) return; // stopped now
        inflight.current = null;
        setRun(null);
        update((q) =>
          finish(
            q,
            book.path,
            e.ok ? { ok: true } : { ok: false, workDir: e.workDir },
          ),
        );
        onEndRef.current(book, e);
      };
      deps
        .transcribeBook(book, {
          signal: ctl.signal,
          onProgress: (progress) => {
            if (inflight.current !== ctl) return;
            setRun((r) => ({
              progress,
              stepStartedAt:
                r && r.progress.step === progress.step
                  ? r.stepStartedAt
                  : deps.now(),
            }));
          },
        })
        .then(
          (run) => end({ ok: true, run }),
          (error: unknown) =>
            end({
              ok: false,
              workDir: error instanceof BookRunError ? error.workDir : "",
            }),
        );
    }

    /** `S`: start, stop after this book, or stop now. */
    function press(): Pressed {
      let pressed: Pressed = "empty";
      update((q) => {
        const [next, p] = pressS(q);
        pressed = p;
        return next;
      });
      return pressed;
    }

    return { update, press };
  }, [deps, getQueue, setQueue]);

  // Elapsed time moves while a book is transcribed.
  const [tick, setTick] = useState(0);
  useEffect(
    () =>
      queue.active
        ? deps.after(RUN_TICK_MS, () => setTick((t) => t + 1))
        : undefined,
    [deps, queue.active, tick],
  );

  useEffect(() => () => inflight.current?.abort(), []);

  return { queue, getQueue, run, ...actions };
}
