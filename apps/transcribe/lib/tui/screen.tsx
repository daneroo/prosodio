/** @jsxImportSource @opentui/react */
/**
 * The transcribe TUI's screen (layout A of the prototype, spec #86): a header
 * box, the views box with its tabs in the top edge, the detail line, the run
 * box and the legend. Its outside world comes in as one dependency object.
 * It holds the session's state, wires keys and lays the boxes out; the rules
 * and the box contents live beside it.
 */
import {
  useKeyboard,
  useRenderer,
  useTerminalDimensions,
} from "@opentui/react";
import { useMemo, useState } from "react";
import type { TranscribeTuiDeps } from "./deps.ts";
import { detailSegs, useConfirmation, useMessage } from "./detail.ts";
import { C, Line, Panel, s } from "./draw.tsx";
import { useDurations } from "./durations.ts";
import {
  editSearch,
  endsTyping,
  findBooks,
  INITIAL_FIND,
  nextSort,
} from "./find.ts";
import { headerLines, LOGO, pickFit } from "./header.ts";
import { legendItems, legendSegs } from "./legend.ts";
import type { Book } from "./library.ts";
import {
  addable,
  addAll,
  EMPTY_QUEUE,
  isQueued,
  markOf,
  remove,
  toggle,
} from "./queue.ts";
import { runLines } from "./run.ts";
import {
  bookRows,
  filterSegs,
  tabTitle,
  type ViewId,
  VIEWS,
} from "./views.tsx";

/** Rows `PgUp` / `PgDn` move. */
const PAGE = 10;

/** Height from which the run box has two lines instead of one. */
const RUN_BOX_TWO_LINES_MIN_HEIGHT = 18;

export function Screen({ deps }: { deps: TranscribeTuiDeps }) {
  const renderer = useRenderer();
  const { width, height } = useTerminalDimensions();
  const [{ books, totals }] = useState(() => deps.library.load());
  const [storage] = useState(() => deps.library.storage());
  const [view, setView] = useState<ViewId>("untranscribed");
  const [sel, setSel] = useState<Record<ViewId, number>>({
    untranscribed: 0,
    queue: 0,
    failed: 0,
  });
  const [find, setFind] = useState(INITIAL_FIND);
  const [typing, setTyping] = useState(false);
  const [showDuration, setShowDuration] = useState(false);
  const [queue, setQueue] = useState(EMPTY_QUEUE);
  const [message, flash] = useMessage(deps.after);
  const { confirmation, ask, answer } = useConfirmation();

  const shown = useMemo(() => findBooks(books, find), [books, find]);
  const shownPaths = useMemo(() => shown.map((b) => b.path), [shown]);
  const { durations, pending } = useDurations(
    deps.library,
    shownPaths,
    showDuration,
  );
  // Failed books come with #91.
  const failed: Book[] = [];
  const rowsOf: Record<ViewId, readonly Book[]> = {
    untranscribed: shown,
    queue: queue.waiting,
    failed,
  };
  const list = rowsOf[view];
  const cur = Math.min(sel[view], Math.max(0, list.length - 1));
  const setCur = (i: number) =>
    setSel((x) => ({
      ...x,
      [view]: Math.max(0, Math.min(i, list.length - 1)),
    }));

  const quit = () => renderer.destroy();

  /** ⏎ in Untranscribed: queue or unqueue, then move down, so ⏎ ⏎ ↓ ⏎ works. */
  const toggleSelected = () => {
    const b = shown[cur];
    if (!b) return;
    const queued = isQueued(queue, b.path);
    setQueue((q) => toggle(q, b));
    setCur(cur + 1);
    flash(`${queued ? "Unqueued" : "Queued"} ${b.name}`);
  };

  /** A: queue every shown book not queued yet, once confirmed. */
  const addAllShown = () => {
    const add = addable(queue, shown);
    if (!add.length) return flash("Nothing to add");
    ask({
      text: `Add ${add.length} books to the queue?`,
      yes: () => {
        setQueue((q) => addAll(q, add));
        flash(`Queued ${add.length} books`);
      },
    });
  };

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") return quit();
    if (answer(key)) return;
    if (typing) {
      // Functional updates: keys typed fast arrive before the next render.
      if (endsTyping(key)) setTyping(false);
      else setFind((f) => ({ ...f, search: editSearch(f.search, key) }));
      return setSel((x) => ({ ...x, untranscribed: 0 }));
    }
    if (key.name === "tab") {
      const step = key.shift ? VIEWS.length - 1 : 1;
      const i = VIEWS.findIndex((v) => v.id === view);
      return setView(VIEWS[(i + step) % VIEWS.length]!.id);
    }
    if (key.name === "up") return setCur(cur - 1);
    if (key.name === "down") return setCur(cur + 1);
    if (key.name === "pageup") return setCur(cur - PAGE);
    if (key.name === "pagedown") return setCur(cur + PAGE);
    const ch = key.sequence;
    if (ch === "q") return quit();
    if (view === "untranscribed") {
      if (ch === "/") return setTyping(true);
      if (key.name === "escape") return setFind((f) => ({ ...f, search: "" }));
      if (ch === "e")
        return setFind((f) => ({ ...f, ebookRequired: !f.ebookRequired }));
      if (ch === "o") return setFind((f) => ({ ...f, sort: nextSort(f.sort) }));
      if (ch === "d") return setShowDuration((x) => !x);
      if (key.name === "return") return toggleSelected();
      if (ch === "A") return addAllShown();
    }
    if (
      view === "queue" &&
      (key.name === "delete" || key.name === "backspace")
    ) {
      const b = queue.waiting[cur];
      if (b) setQueue((q) => remove(q, b.path));
    }
  });

  const inner = width - 2;
  const runRows = height >= RUN_BOX_TWO_LINES_MIN_HEIGHT ? 2 : 1;
  const filterH = view === "untranscribed" ? 1 : 0;
  // header 4, views box edges 2, detail 1, run box 2 + rows, legend 1
  const listH = Math.max(0, height - 4 - 2 - filterH - 1 - (2 + runRows) - 1);
  const header = headerLines({
    totals,
    untranscribedWithEbook: books.filter((b) => b.hasEbook).length,
    storage,
    autoClean: true,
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
        title={tabTitle(view, (v) => rowsOf[v].length)}
      >
        {filterH ? (
          <Line
            width={inner}
            segs={filterSegs({
              find,
              typing,
              duration: { shown: showDuration, pending, total: shown.length },
            })}
          />
        ) : null}
        <box flexDirection="column" height={listH}>
          {list.length ? (
            bookRows({
              view,
              list,
              cur,
              w: inner - 1,
              h: listH,
              durations: showDuration && view !== "failed" ? durations : null,
              markOf: (path) => markOf(queue, path),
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
          selected: selected ? [s(" ", C.dim), s(selected.name, C.dim)] : [],
        })}
      />
      <Panel
        width={width}
        color={C.faint}
        title={[s(" "), s(" ■ STOPPED ", C.text, true, C.faint), s(" ")]}
        right={[s(` done 0 · failed ${failed.length} `, C.dim)]}
      >
        {runLines({ waiting: queue.waiting.length, rows: runRows }).map(
          (segs, i) => (
            <Line key={i} width={inner} segs={segs} />
          ),
        )}
      </Panel>
      <Line
        width={width}
        bg={C.bar}
        segs={legendSegs(
          legendItems({ view, typing, confirming: !!confirmation }),
          width,
        )}
      />
    </box>
  );
}
