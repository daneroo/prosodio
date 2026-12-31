/** The window that `WATCH=1` opens, to follow a long run of the locate sweep. */

import { chromium } from "playwright";

import { formatCompactDuration } from "../src/lib/browse";
import type { BookResult } from "./locate-regressions";
import type { ListedBook } from "./locate-sweep";

interface Row {
  state: "running" | "done" | "waiting";
  bad: boolean;
  /** One per column: name, the four counts, status. */
  cells: Array<string>;
}

const FILTERS = {
  all: () => true,
  running: (row: Row) => row.state === "running",
  remaining: (row: Row) => row.state !== "done",
  errors: (row: Row) => row.bad,
};

const html = (title: string, total: number, origin: string) => `<!doctype html>
<title>${title}</title><style>
  body { font: 14px system-ui; margin: 0 24px 24px; background: #111827; color: #e5e7eb }
  h1 { font-size: 20px; margin: 20px 0 4px }
  p { color: #9ca3af; margin: 0 0 12px }
  progress { width: 100%; height: 16px }
  #times { display: flex; justify-content: space-between; margin-bottom: 12px }
  #times, button, td { font-variant-numeric: tabular-nums }
  button { font: inherit; color: #9ca3af; background: none; padding: 4px 10px;
    border: 1px solid #4b5563; border-radius: 6px; margin: 0 6px 8px 0 }
  button[aria-pressed=true] { color: #111827; background: #e5e7eb }
  /* Fixed widths, so that no text moves a column. */
  table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0 }
  th { width: 110px }
  th:first-child { width: auto }
  th:last-child { width: 300px }
  th { position: sticky; top: 0; background: #111827; padding: 8px 16px 8px 0;
    border-bottom: 1px solid #4b5563; font-weight: 600 }
  td { padding: 2px 16px 2px 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
  th, td { text-align: right }
  th:first-child, td:first-child, th:last-child, td:last-child { text-align: left }
  .waiting { color: #6b7280 }
  .running { color: #93c5fd }
  .bad { color: #f87171 }
</style>
<h1>${title}: could the player find every word?</h1>
<p>${total} books, on a server of its own (${origin}), not your dev server.</p>
<div id="count"></div><progress id="bar" max="${total}" value="0"></progress>
<div id="times"><span id="elapsed"></span><span id="left"></span></div>
<p>Matched words are the ones paired with a word in the audio. All words are the
whole ebook. "Not found" counts the ones the player couldn't find on the page.</p>
<div id="filters">${Object.keys(FILTERS)
  .map((name) => `<button data-filter="${name}"></button>`)
  .join("")}</div>
<table><thead><tr><th>Book<th>Matched words<th>Not found<th>All words<th>Not found<th>Status</thead>
<tbody id="rows"></tbody></table>
<script>
  const filters = { ${Object.entries(FILTERS)
    .map(([name, keep]) => `${name}: ${keep.toString()}`)
    .join(", ")} };
  let active = "all";
  let state;
  function show(next) {
    state = next;
    for (const id in state.text) document.getElementById(id).textContent = state.text[id];
    document.getElementById("bar").value = state.done;
    for (const button of document.querySelectorAll("button")) {
      const name = button.dataset.filter;
      const count = state.rows.filter(filters[name]).length;
      button.textContent = name[0].toUpperCase() + name.slice(1) + " " + count;
      button.setAttribute("aria-pressed", String(name === active));
    }
    document.getElementById("rows").replaceChildren(
      ...state.rows.filter(filters[active]).map((row) => {
        const tr = document.createElement("tr");
        tr.className = row.bad ? "bad" : row.state;
        for (const cell of row.cells) {
          const td = tr.insertCell();
          td.textContent = td.title = cell;
        }
        return tr;
      }),
    );
  }
  document.getElementById("filters").onclick = (event) => {
    active = event.target.dataset.filter ?? active;
    show(state);
  };
</script>`;

export async function openBoard(
  set: string,
  books: Array<ListedBook>,
  origin: string,
) {
  const url = `${origin}/e2e-${set}`;
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: null });
  const body = html(`e2e ${set}`, books.length, origin);
  await page.route(url, (route) =>
    route.fulfill({ contentType: "text/html; charset=utf-8", body }),
  );
  await page.goto(url);
  const running = new Map<string, string>();
  const results = new Map<string, BookResult>();
  const started = Date.now();

  /** Closing the window must not stop the run, so a failed draw is ignored. */
  const draw = () => {
    const done = results.size;
    const elapsed = (Date.now() - started) / 1000;
    const left = done > 0 ? (elapsed / done) * (books.length - done) : null;
    const words = [...results.values()].reduce((n, r) => n + r.all.tokens, 0);
    const state = {
      done,
      rows: rowsOf(books, running, results),
      text: {
        count: `${done} of ${books.length} books, ${words.toLocaleString("en")} words`,
        elapsed: formatCompactDuration(elapsed),
        left: left === null ? "" : `−${formatCompactDuration(left)}`,
      },
    };
    return page
      .evaluate((next) => {
        (window as unknown as { show: (s: typeof next) => void }).show(next);
      }, state)
      .catch(() => undefined);
  };
  await draw();
  const clock = setInterval(() => void draw(), 1000);

  return {
    progress(id: string, text: string) {
      running.set(id, text);
    },
    finish(result: BookResult) {
      running.delete(result.id);
      results.set(result.id, result);
    },
    /** Resolves when you close the window. */
    async closed() {
      clearInterval(clock);
      await draw();
      if (!page.isClosed()) await page.waitForEvent("close", { timeout: 0 });
      await browser.close();
    },
  };
}

/** Running books first, then the finished ones, newest first, then the queue. */
function rowsOf(
  books: Array<ListedBook>,
  running: Map<string, string>,
  results: Map<string, BookResult>,
): Array<Row> {
  const names = new Map(books.map(({ id, name }) => [id, name]));
  const noCounts = ["", "", "", ""];
  return [
    ...[...running].map(([id, at]): Row => ({
      state: "running",
      bad: false,
      cells: [names.get(id) ?? id, ...noCounts, at],
    })),
    ...[...results.values()]
      .reverse()
      .map(({ name, matched, all, error }): Row => {
        const counts = [matched.tokens, matched.failed, all.tokens, all.failed];
        return {
          state: "done",
          bad: Boolean(error) || matched.failed + all.failed > 0,
          cells: error
            ? [name, ...noCounts, error]
            : [name, ...counts.map((n) => n.toLocaleString("en")), "done"],
        };
      }),
    ...books
      .filter(({ id }) => !running.has(id) && !results.has(id))
      .map(({ name }): Row => ({
        state: "waiting",
        bad: false,
        cells: [name, ...noCounts, "waiting"],
      })),
  ];
}
