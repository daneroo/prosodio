/** @jsxImportSource @opentui/react */
/**
 * The transcribe TUI's screen (layout A of the prototype, spec #86): a header
 * box, the views box with its tabs in the top edge, the detail line, the run
 * box and the legend. Its outside world comes in as one dependency object.
 * It holds the session's state, wires keys and lays the boxes out; the rules
 * and the box contents live beside it.
 */

import { decodePasteBytes, stripAnsiSequences } from "@opentui/core";
import {
  useKeyboard,
  usePaste,
  useRenderer,
  useTerminalDimensions,
} from "@opentui/react";
import { useMemo, useRef, useState } from "react";

import type { TranscribeTuiDeps } from "./deps.ts";
import { detailSegs, useConfirmation, useMessage } from "./detail.ts";
import { C, Line, Panel, s } from "./draw.tsx";
import { useDurations } from "./durations.ts";
import {
  editSearch,
  endsTyping,
  type Filter,
  findBooks,
  findTranscribed,
  INITIAL_FILTER,
  INITIAL_SORT,
  nextSort,
  pasteSearch,
} from "./find.ts";
import { formatSize } from "./format.ts";
import { headerLines, LOGO, pickFit } from "./header.ts";
import { useLatest } from "./latest.ts";
import { legendItems, legendSegs } from "./legend.ts";
import type { Book, TranscribedBook } from "./library.ts";
import { type BookEnd, useQueueRun } from "./queue-run.ts";
import {
  addable,
  addAll,
  isActive,
  isQueued,
  marksOf,
  type Pressed,
  remove,
  toggle,
  workCleaned,
} from "./queue.ts";
import { totalRate } from "./rate.ts";
import {
  progressLine,
  RUN_COLOR,
  runCounts,
  runLines,
  runTitle,
} from "./run.ts";
import {
  bookColumns,
  bookRows,
  failedDetail,
  failedRows,
  type FindView,
  filterSegs,
  isFindView,
  rateSegs,
  sortSegs,
  TRANSCRIBED_COLUMNS,
  tabTitle,
  transcribedDetail,
  type ViewId,
  VIEWS,
} from "./views.tsx";

/** Rows `PgUp` / `PgDn` move. */
const PAGE = 10;

/** Height from which the run box has two lines instead of one. */
export const RUN_BOX_TWO_LINES_MIN_HEIGHT = 18;

/** The smallest pane the boxes fit: narrower or shorter shows "enlarge pane"
 * and the progress line. 12 rows is the boxes with no list row (header 4,
 * views box 3 with the filter line, detail 1, one-line run box 3, legend 1).
 * The prototype said 40×8, but its boxes crashed from 8 to 11 rows. */
export const MIN_PANE = { width: 40, height: 12 };

/** What the detail line says after `S`. */
const PRESSED_MESSAGE: Partial<Record<Pressed, string>> = {
  empty: "Queue is empty · add books with ⏎ or A",
  stopping: "Stopping after this book · S again stops now",
  "stopped-now": "Stopped now · interrupted book is back in the queue",
};

/** What the detail line says when a book is transcribed. */
const WRITTEN = "Transcript written";
const WRITTEN_CLEANED = `${WRITTEN} · work and cached WAV removed`;

export function Screen({ deps }: { deps: TranscribeTuiDeps }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [loaded] = useState(() => deps.library.load());
  const { totals } = loaded;
  // Key handlers read state through the getters: keys can arrive faster
  // than renders, and each must see the previous key's effect.
  const [books, setBooks, getBooks] = useLatest<readonly Book[]>(loaded.books);
  const [transcribed, setTranscribed, getTranscribed] = useLatest<
    readonly TranscribedBook[]
  >(loaded.transcribed);
  const [storage, setStorage] = useState(() => deps.library.storage());
  /** Measure the transcription cache and transcription work again. */
  const measure = () => {
    const now = deps.library.storage();
    setStorage(now);
    return now;
  };
  const [autoClean, setAutoClean, getAutoClean] = useLatest(true);
  // A book must not start while X deletes the cache under it.
  const cleaning = useRef(false);
  /** The pane is too small for the screen (set while rendering). */
  const tooSmall = useRef(false);
  const [view, setView, getView] = useLatest<ViewId>("untranscribed");
  const [sel, setSel, getSel] = useLatest<Record<ViewId, number>>({
    untranscribed: 0,
    queue: 0,
    failed: 0,
    transcribed: 0,
  });
  // Each finding view keeps its own search and ebook filter.
  const [filters, setFilters, getFilters] = useLatest<Record<FindView, Filter>>(
    { untranscribed: INITIAL_FILTER, transcribed: INITIAL_FILTER },
  );
  const setFilter = (v: FindView, change: (f: Filter) => Filter) =>
    setFilters((fs) => ({ ...fs, [v]: change(fs[v]) }));
  const [sort, setSort, getSort] = useLatest(INITIAL_SORT);
  /** The view whose search is being typed. */
  const [typing, setTyping, getTyping] = useLatest<FindView | null>(null);
  const [showDuration, setShowDuration] = useState(false);
  const [message, flash] = useMessage(deps.after);
  const { confirmation, ask, answer } = useConfirmation();
  const { queue, getQueue, run, update, press } = useQueueRun(
    deps,
    (book: Book, end: BookEnd) => {
      if (!end.ok) {
        measure();
        return flash(
          getQueue().active ? "Book failed · next book" : "Book failed",
        );
      }
      setBooks((bs) => bs.filter((b) => b.path !== book.path));
      // Into Transcribed with its run's values, no rescan; being the newest
      // transcript, it shows on top.
      setTranscribed((ts) => [
        { ...book, transcript: end.run.transcript },
        ...ts.filter((t) => t.path !== book.path),
      ]);
      if (!getAutoClean()) {
        measure();
        return flash(WRITTEN);
      }
      // Auto-clean: only a successful run, never a failed one.
      deps.library.cleanRun(end.run).then(
        () => {
          measure();
          flash(WRITTEN_CLEANED);
        },
        () => {
          measure();
          flash(`${WRITTEN} · auto-clean failed`);
        },
      );
    },
  );

  const shown = useMemo(
    () => findBooks(books, filters.untranscribed, sort),
    [books, filters.untranscribed, sort],
  );
  const shownTranscribed = useMemo(
    () => findTranscribed(transcribed, filters.transcribed),
    [transcribed, filters.transcribed],
  );
  const shownPaths = useMemo(() => shown.map((b) => b.path), [shown]);
  const { durations, pending } = useDurations(
    deps.library,
    shownPaths,
    showDuration,
  );
  const rowsOf: Record<ViewId, readonly Book[]> = {
    untranscribed: shown,
    queue: queue.waiting,
    failed: queue.failed.map((f) => f.book),
    transcribed: shownTranscribed,
  };
  const list = rowsOf[view];
  const cur = Math.min(sel[view], Math.max(0, list.length - 1));

  /** The current view, its rows and selection, as of the last key. */
  const current = () => {
    const v = getView();
    const rowsFor: Record<ViewId, () => readonly Book[]> = {
      untranscribed: () =>
        findBooks(getBooks(), getFilters().untranscribed, getSort()),
      queue: () => getQueue().waiting,
      failed: () => getQueue().failed.map((f) => f.book),
      transcribed: () =>
        findTranscribed(getTranscribed(), getFilters().transcribed),
    };
    const rows = rowsFor[v]();
    const i = Math.min(getSel()[v], Math.max(0, rows.length - 1));
    return { v, rows, i };
  };
  const move = (by: number) => {
    const { v, rows, i } = current();
    setSel((x) => ({
      ...x,
      [v]: Math.max(0, Math.min(i + by, rows.length - 1)),
    }));
  };

  const quit = () => renderer.destroy();

  /** S: start, stop after this book, or stop now. */
  const pressS = () => {
    if (cleaning.current && getQueue().status === "stopped")
      return flash("Cleaning · start once it is done");
    const say = PRESSED_MESSAGE[press()];
    if (say) flash(say);
  };

  /** ⏎ in Untranscribed: queue or unqueue, then move down, so ⏎ ⏎ ↓ ⏎ works.
   * The book being transcribed only says so. */
  const toggleSelected = () => {
    const { rows, i } = current();
    const b = rows[i];
    if (!b) return;
    const q = getQueue();
    if (isActive(q, b.path))
      return flash("Being transcribed · S stops the queue");
    const queued = isQueued(q, b.path);
    update((x) => toggle(x, b));
    move(1);
    flash(`${queued ? "Unqueued" : "Queued"} ${b.name}`);
  };

  /** A: queue every shown book not queued yet, once confirmed. */
  const addAllShown = () => {
    const add = addable(getQueue(), current().rows);
    if (!add.length) return flash("Nothing to add");
    ask({
      text: `Add ${add.length} books to the queue?`,
      yes: () => {
        update((q) => addAll(q, add));
        flash(`Queued ${add.length} books`);
      },
    });
  };

  /** X: delete the transcription cache and transcription work, once
   * confirmed with their counts and sizes; refused while a book runs. */
  const cleanAll = () => {
    if (getQueue().active) return flash("Clean when the queue is idle");
    if (cleaning.current) return flash("Already cleaning");
    const { cache, work } = measure();
    ask({
      text: `Delete cache ${cache.count} files ${formatSize(cache.bytes)} and work ${work.count} runs ${formatSize(work.bytes)}?`,
      yes: () => {
        cleaning.current = true;
        deps.library
          .clean()
          .then(
            () => {
              update(workCleaned);
              flash("Cache and work cleaned");
            },
            (error: unknown) =>
              flash(
                `Clean failed · ${error instanceof Error ? error.message : String(error)}`,
              ),
          )
          .finally(() => {
            cleaning.current = false;
            measure();
          });
      },
    });
  };

  useKeyboard((key) => {
    // Holding S or Ctrl+C must not escalate from stop-after to stop-now.
    const stopKey = (key.ctrl && key.name === "c") || key.sequence === "S";
    if (stopKey && key.repeated) return;
    if (key.ctrl && key.name === "c")
      return getQueue().status === "stopped" ? quit() : pressS();
    // Too small a pane shows only the progress line: S works, nothing else,
    // and a confirmation it hides is dropped, never answered.
    if (tooSmall.current) {
      ask(null);
      if (key.sequence === "S") pressS();
      return;
    }
    if (answer(key)) return;
    const typed = getTyping();
    if (typed) {
      if (endsTyping(key)) setTyping(null);
      else
        setFilter(typed, (f) => ({ ...f, search: editSearch(f.search, key) }));
      return setSel((x) => ({ ...x, [typed]: 0 }));
    }
    if (key.name === "tab") {
      const step = key.shift ? VIEWS.length - 1 : 1;
      return setView((v) => {
        const i = VIEWS.findIndex((x) => x.id === v);
        return VIEWS[(i + step) % VIEWS.length]!.id;
      });
    }
    if (key.name === "up") return move(-1);
    if (key.name === "down") return move(1);
    if (key.name === "pageup") return move(-PAGE);
    if (key.name === "pagedown") return move(PAGE);
    const ch = key.sequence;
    if (ch === "S") return pressS();
    if (ch === "T") return setAutoClean((a) => !a);
    if (ch === "X") return cleanAll();
    if (ch === "q")
      return getQueue().active
        ? flash("A book is running · stop the queue first (S)")
        : quit();
    const { v, rows, i } = current();
    if (isFindView(v)) {
      if (ch === "/") return setTyping(v);
      if (key.name === "escape")
        return setFilter(v, (f) => ({ ...f, search: "" }));
      if (ch === "e")
        return setFilter(v, (f) => ({ ...f, ebookRequired: !f.ebookRequired }));
    }
    if (v === "untranscribed") {
      if (ch === "o") return setSort(nextSort);
      if (ch === "d") return setShowDuration((x) => !x);
      if (key.name === "return") return toggleSelected();
      if (ch === "A") return addAllShown();
    }
    if (v === "queue" && (key.name === "delete" || key.name === "backspace")) {
      const b = rows[i];
      if (b) update((q) => remove(q, b.path));
    }
  });

  // A paste is text, never keys: it goes into the search while typing one,
  // and is ignored otherwise.
  usePaste((event) => {
    const typed = getTyping();
    if (!typed) return;
    const text = stripAnsiSequences(decodePasteBytes(event.bytes));
    setFilter(typed, (f) => ({ ...f, search: pasteSearch(f.search, text) }));
    setSel((x) => ({ ...x, [typed]: 0 }));
  });

  tooSmall.current = width < MIN_PANE.width || height < MIN_PANE.height;
  if (tooSmall.current)
    return (
      <box flexDirection="column">
        <Line segs={[s(" enlarge pane ", C.yellow, true)]} />
        <Line segs={progressLine({ queue, run, now: deps.now(), w: width })} />
      </box>
    );

  const inner = width - 2;
  const runRows = height >= RUN_BOX_TWO_LINES_MIN_HEIGHT ? 2 : 1;
  const filterH = isFindView(view) ? 1 : 0;
  // header 4, views box edges 2, detail 1, run box 2 + rows, legend 1
  const listH = height - 4 - 2 - filterH - 1 - (2 + runRows) - 1;
  const header = headerLines({
    // The vtt total grows as books finish.
    totals: { ...totals, vtt: totals.vtt + queue.done },
    untranscribedWithEbook: books.filter((b) => b.hasEbook).length,
    storage,
    autoClean,
  });
  const selected = list[cur];

  return (
    <box flexDirection="column" width={width} height={height}>
      <Panel width={width} color={C.faint} title={LOGO}>
        {header.map((line, i) => (
          <Line key={i} width={inner} segs={pickFit(line, inner)} />
        ))}
      </Panel>
      <Panel
        width={width}
        height={listH + filterH + 2}
        color={C.faint}
        title={tabTitle(view, (v) => rowsOf[v].length, width)}
      >
        {isFindView(view) ? (
          <Line
            width={inner}
            segs={filterSegs({
              filter: filters[view],
              typing: typing === view,
              settings:
                view === "untranscribed"
                  ? sortSegs({
                      sort,
                      duration: {
                        shown: showDuration,
                        pending,
                        total: shown.length,
                      },
                    })
                  : rateSegs(
                      totalRate(shownTranscribed.map((b) => b.transcript)),
                    ),
            })}
          />
        ) : null}
        <box flexDirection="column" height={listH}>
          {view === "failed" && list.length ? (
            failedRows({ list: queue.failed, cur, w: inner - 1, h: listH })
          ) : view === "transcribed" && list.length ? (
            bookRows({
              view,
              list: shownTranscribed,
              cur,
              w: inner - 1,
              h: listH,
              columns: TRANSCRIBED_COLUMNS,
              // Queue marks never apply to a transcribed book.
              marksOf: () => [],
            })
          ) : list.length ? (
            bookRows({
              view,
              list,
              cur,
              w: inner - 1,
              h: listH,
              columns: bookColumns(showDuration ? durations : null),
              marksOf: (path) => marksOf(queue, path),
            })
          ) : (
            <Line
              segs={[s(`  ${VIEWS.find((v) => v.id === view)!.empty}`, C.dim)]}
            />
          )}
        </box>
      </Panel>
      <Line
        width={width}
        segs={detailSegs({
          confirmation,
          message,
          selected:
            view === "failed" && queue.failed[cur]
              ? failedDetail(queue.failed[cur])
              : view === "transcribed" && shownTranscribed[cur]
                ? transcribedDetail(shownTranscribed[cur])
                : selected
                  ? [s(" ", C.dim), s(selected.name, C.dim)]
                  : [],
        })}
      />
      <Panel
        width={width}
        color={RUN_COLOR[queue.status]}
        title={runTitle(queue.status)}
        right={runCounts(queue)}
      >
        {runLines({ queue, run, now: deps.now(), inner, rows: runRows }).map(
          (segs, i) => (
            <Line key={i} width={inner} segs={segs} />
          ),
        )}
      </Panel>
      <Line
        width={width}
        bg={C.bar}
        segs={legendSegs(
          legendItems({
            view,
            status: queue.status,
            typing: !!typing,
            confirming: !!confirmation,
          }),
          width,
        )}
      />
    </box>
  );
}
