/** The window that `WATCH=1 bun run ci:private` opens, to follow a long run. */

import { chromium } from "playwright";

import type { BookResult } from "./private-regressions";

const HTML = `<!doctype html><title>ci:private</title><style>
  body { font: 14px system-ui; margin: 24px; background: #111827; color: #e5e7eb }
  progress { width: 100%; height: 16px }
  #now { min-height: 7em; color: #9ca3af }
  td { padding: 2px 16px 2px 0; font-variant-numeric: tabular-nums }
  td + td { text-align: right }
  .bad { color: #f87171 }
</style><h1 id="count"></h1><progress id="bar"></progress><pre id="now"></pre>
<table><thead><tr><td>Book<td>Matched words<td>fail<td>All words<td>fail</thead>
<tbody id="done"></tbody></table>`;

export async function openBoard(total: number) {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage({ viewport: null });
  await page.setContent(HTML);
  const running = new Map<string, string>();
  const started = Date.now();
  let done = 0;
  let words = 0;

  /** Closing the window must not stop the run. */
  const draw = (result: BookResult | null) => {
    const minutes = ((Date.now() - started) / 60_000).toFixed(1);
    const state = {
      count: `${done} of ${total} books, ${words.toLocaleString("en")} words, ${minutes} min`,
      now: [...running].map(([name, at]) => `${name}: ${at}`).join("\n"),
      done,
      total,
      result,
    };
    return page
      .evaluate((s) => {
        const at = (id: string) => document.getElementById(id);
        at("count")?.replaceChildren(s.count);
        at("now")?.replaceChildren(s.now);
        at("bar")?.setAttribute("max", String(s.total));
        at("bar")?.setAttribute("value", String(s.done));
        if (!s.result) return;
        const { name, matched, all, error } = s.result;
        const row = document.createElement("tr");
        const cells = error
          ? [name, error]
          : [name, matched.tokens, matched.failed, all.tokens, all.failed];
        for (const cell of cells) row.insertCell().textContent = String(cell);
        if (error || matched.failed + all.failed > 0) row.className = "bad";
        at("done")?.prepend(row);
      }, state)
      .catch(() => undefined);
  };

  return {
    progress(name: string, text: string) {
      running.set(name, text);
      void draw(null);
    },
    finish(result: BookResult) {
      running.delete(result.name);
      done += 1;
      words += result.all.tokens;
      void draw(result);
    },
    /** Resolves when you close the window. */
    async closed() {
      if (!page.isClosed()) await page.waitForEvent("close", { timeout: 0 });
      await browser.close();
    },
  };
}
