import type { CatalogBook } from "./catalog.ts";
import type { QueueSnapshot } from "./queue-controller.ts";

interface ViewSnapshot {
  books: readonly CatalogBook[];
  conflictCount: number;
  showConflicts: boolean;
  selected: number;
  queue: QueueSnapshot;
  message: string;
  rows: number;
  columns: number;
}

const graphemes = new Intl.Segmenter();

export function renderView(view: ViewSnapshot): string {
  const { books, conflictCount, queue, selected, showConflicts } = view;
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
  const footer = [
    "↑/↓ Select",
    showConflicts ? "C Library" : "Enter Add selected",
    !showConflicts && conflictCount > 0 ? "C Conflicts" : "",
    !activeLines.length ? "Q Quit" : "",
  ]
    .filter(Boolean)
    .join("  ·  ");

  if (view.rows < 8 + activeLines.length) {
    return [
      "Prosodio Transcribe",
      "Enlarge the terminal to browse",
      queueHeader,
      ...activeLines,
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
  const start = Math.max(0, selected - libraryRows + 1);
  const libraryLines = books
    .slice(start, start + libraryRows)
    .map((book, index) => {
      const label = showConflicts ? book.relativePath : book.basename;
      return `${start + index === selected ? "> " : "  "}${label}`;
    });
  if (books.length === 0)
    libraryLines.push("  No untranscribed books with matching ebooks");

  const waitingLines = queue.waiting
    .slice(0, queue.waiting.length > queueRows ? queueRows - 1 : queueRows)
    .map((book) => `  ${book.basename}`);
  if (queue.waiting.length > queueRows) {
    waitingLines.push(
      `  … and ${queue.waiting.length - waitingLines.length} more`,
    );
  }
  if (queue.waiting.length === 0) waitingLines.push("  No books waiting");

  const libraryHeader = showConflicts
    ? `Duplicate output basenames · ${conflictCount} books blocked`
    : `Untranscribed · Matching ebook · ${books.length} books${conflictCount ? ` · ${conflictCount} with conflicts` : ""}`;

  const pad = (lines: string[], count: number) =>
    Array.from({ length: count }, (_, index) => lines[index] ?? "");

  return [
    "Prosodio Transcribe",
    libraryHeader,
    ...pad(libraryLines, libraryRows),
    "",
    queueHeader,
    ...activeLines,
    ...pad(waitingLines, queueRows),
    view.message,
    footer,
  ]
    .map((line) => fit(line, view.columns))
    .join("\r\n");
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
