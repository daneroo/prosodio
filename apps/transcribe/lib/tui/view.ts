import { secondsToVttTime } from "@prosodio/vtt";
import type { CatalogBook } from "./catalog.ts";
import type { QueueSnapshot } from "./queue-controller.ts";

interface ViewSnapshot {
  books: readonly CatalogBook[];
  conflictCount: number;
  libraryView: "untranscribed" | "processed" | "conflicts";
  showFailures: boolean;
  canRetry: boolean;
  selected: number;
  waitingSelected: number;
  focus: "library" | "search" | "queue";
  search: string;
  requireEbook: boolean;
  sort: "newest" | "filename";
  eligibleCount: number;
  queue: QueueSnapshot;
  message: string;
  rows: number;
  columns: number;
}

const graphemes = new Intl.Segmenter();

export function renderView(view: ViewSnapshot): string {
  const {
    books,
    conflictCount,
    focus,
    queue,
    selected,
    libraryView,
    showFailures,
  } = view;
  const showConflicts = libraryView === "conflicts";
  const showProcessed = libraryView === "processed";
  const failedLabel = `Failed (${queue.failures.length})`;
  const status = {
    stopped: "Stopped",
    running: "Running",
    stopping: "Stopping",
  }[queue.status];
  const control =
    queue.status === "running"
      ? "S Stop queue"
      : queue.status === "stopped" && queue.waiting.length
        ? "S Start queue"
        : "";
  const queueHeader = [
    `Queue · ${status} · ${queue.waiting.length} waiting`,
    control,
  ]
    .filter(Boolean)
    .join("  ·  ");
  const activeLines = queue.active.map(({ book, progress }) => {
    const segment =
      "segments" in progress && progress.segments > 1
        ? ` · segment ${progress.segment}/${progress.segments}`
        : "";
    const percent =
      "percent" in progress && progress.percent !== undefined
        ? ` · ${progress.percent}%`
        : "";
    return `  Active  ${progress.phase}${percent}${segment}  ·  ${book.basename}`;
  });
  const keys = {
    library: showFailures
      ? [
          "F Library",
          "Tab Queue",
          "↑/↓ Select",
          view.canRetry ? "Enter Retry" : "",
        ]
      : [
          showConflicts
            ? ""
            : showProcessed
              ? "P Untranscribed"
              : "P Processed",
          `F ${failedLabel}`,
          "Tab Queue",
          "↑/↓ Select",
          showConflicts
            ? "C Library"
            : showProcessed
              ? ""
              : "Enter Add selected",
          libraryView === "untranscribed"
            ? `A Add all filtered (${view.eligibleCount})`
            : "",
          libraryView === "untranscribed" && conflictCount > 0
            ? "C Conflicts"
            : "",
        ],
    search: ["Type to search", "Backspace Erase", "Enter/Esc Done"],
    queue: [
      showFailures ? "F Library" : `F ${failedLabel}`,
      showFailures ? "Tab Failed" : "Tab Library",
      "↑/↓ Select",
      "+/= Up",
      "- Down",
      "Del/Bksp Remove",
    ],
  };
  const footer = [
    ...keys[focus],
    !activeLines.length && focus !== "search" ? "Q Quit" : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  if (view.rows < 8 + activeLines.length) {
    return [
      "Prosodio Transcribe",
      "Enlarge the terminal to browse",
      queueHeader,
      ...activeLines,
      ...(view.message ? [view.message] : []),
      ...(activeLines.length ? [] : ["Q Quit"]),
    ]
      .slice(-view.rows)
      .map((line) => fit(line, view.columns))
      .join("\r\n");
  }

  // Keep the selected library row visible even with two active jobs.
  const queueRows = Math.min(
    4,
    Math.floor(view.rows / 5),
    view.rows - activeLines.length - 7,
  );
  const libraryRows = view.rows - queueRows - activeLines.length - 6;
  const failure = showFailures ? queue.failures[selected] : undefined;
  const logLines = failure?.logPath
    ? wrap(`Log  ${failure.logPath}`, view.columns, libraryRows - 1)
    : [];
  const listRows = libraryRows - logLines.length;
  const start = Math.max(0, selected - listRows + 1);
  const labels = showFailures
    ? queue.failures.map(({ book }) => book.basename)
    : books;
  const libraryLines = labels
    .slice(start, start + listRows)
    .map((label, index) => {
      const prefix =
        focus !== "queue" && start + index === selected ? "> " : "  ";
      if (typeof label === "string") return prefix + label;
      if (showProcessed)
        return prefix + processedLabel(label, view.columns - 2);
      return prefix + (showConflicts ? label.relativePath : label.basename);
    });
  if (labels.length === 0) {
    libraryLines.push(
      showFailures ? "  No failed attempts" : "  No matching books",
    );
  }

  const waitingStart =
    focus === "queue" ? Math.max(0, view.waitingSelected - queueRows + 1) : 0;
  const waitingLines = queue.waiting
    .slice(waitingStart, waitingStart + queueRows)
    .map(
      (book, index) =>
        `${focus === "queue" && waitingStart + index === view.waitingSelected ? "> " : "  "}${book.basename}`,
    );
  if (queue.waiting.length === 0) waitingLines.push("  No books waiting");

  const libraryHeader = showFailures
    ? failedLabel
    : showConflicts
      ? `Duplicate output basenames · ${conflictCount} books blocked`
      : showProcessed
        ? `Processed · ${books.length} books`
        : `Untranscribed · ${books.length} books${conflictCount ? ` · ${conflictCount} with conflicts` : ""}`;
  const filters = showFailures
    ? (failure?.error ?? "")
    : showConflicts
      ? ""
      : showProcessed
        ? "Book · Duration · VTT size · Generated (UTC) · Throughput"
        : `E Ebook [${view.requireEbook ? "Required" : "Optional"}]  ·  O Sort [${view.sort === "newest" ? "M4B newest" : "Filename"}]  ·  / Search [${view.search}]`;

  const pad = (lines: string[], count: number) =>
    Array.from({ length: count }, (_, index) => lines[index] ?? "");

  return [
    "Prosodio Transcribe",
    libraryHeader,
    filters,
    ...pad(libraryLines, listRows),
    ...logLines,
    queueHeader,
    ...activeLines,
    ...pad(waitingLines, queueRows),
    view.message,
    footer,
  ]
    .map((line) => fit(line, view.columns))
    .join("\r\n");
}

function processedLabel(book: CatalogBook, columns: number): string {
  const { durationSec, sizeBytes, generated, throughput } =
    book.transcript ?? {};
  const details = [
    durationSec === undefined
      ? "—"
      : secondsToVttTime(Math.round(durationSec)).split(".")[0],
    sizeBytes === undefined ? "—" : `${sizeBytes.toLocaleString("en-US")} B`,
    generated === undefined
      ? "—"
      : new Date(generated).toISOString().split("T")[0],
    throughput === undefined ? "—" : `${Number(throughput.toPrecision(3))}x`,
  ].join(" · ");
  const nameColumns = Math.max(1, columns - Bun.stringWidth(details) - 3);
  return `${fit(book.basename, nameColumns)} · ${details}`;
}

function wrap(line: string, columns: number, maxRows: number): string[] {
  if (maxRows < 1) return [];
  const safe = line.replace(/\p{Cc}/gu, " ");
  const rows: string[] = [];
  let row = "";
  let width = 0;
  for (const { segment, index } of graphemes.segment(safe)) {
    const size = Bun.stringWidth(segment);
    if (width + size > columns && row) {
      if (rows.length + 1 === maxRows) {
        rows.push(fit(row + safe.slice(index), columns));
        return rows;
      }
      rows.push(row);
      row = "";
      width = 0;
    }
    row += segment;
    width += size;
  }
  if (row) rows.push(row);
  return rows;
}

function fit(line: string, columns: number): string {
  const safe = line.replace(/\p{Cc}/gu, " ");
  if (Bun.stringWidth(safe) <= columns) return safe;

  let result = "";
  let remaining = columns - 1;
  for (const { segment } of graphemes.segment(safe)) {
    remaining -= Bun.stringWidth(segment);
    if (remaining < 0) break;
    result += segment;
  }
  return result + "…";
}
