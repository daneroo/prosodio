/** Shared formatting helpers, so every lab surface and the server's log write
 * dates and sizes the same way. */

/** Formats an ISO timestamp (scannedAt, generatedAt) for display, falling
 * back to the raw input if it doesn't parse. ISO 8601 in local time,
 * timezone omitted, T separator (preferred form — see docs/coding-style.md
 * "Dates"). Locale formats are banned repo-wide. */
export function formatTimestamp(input: string): string {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return input;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  );
}

/** 0.9291 as 92.9%. */
export function formatPercent(ratio: number, decimals = 1): string {
  return `${(ratio * 100).toFixed(decimals)}%`;
}

/** 3235407 as 3,235,407. */
export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

/** Whole minutes: 1034 seconds as 17 min. */
export function formatMinutes(seconds: number): string {
  return `${formatCount(Math.round(seconds / 60))} min`;
}

/** Large counts in thousands, for a histogram's bars: 928812 as 929k. Smaller
 * ones in full, so that round numbers on an axis stay exact. */
export function formatThousands(count: number): string {
  return count < 10_000
    ? formatCount(count)
    : `${formatCount(Math.round(count / 1000))}k`;
}

/** Matching steps in order, phrase length and gap limit: 6 · 4 · 3≤60. */
export function formatSteps(
  steps: ReadonlyArray<{ phraseLength: number; gapLimit?: number }>,
): string {
  return steps
    .map(({ phraseLength, gapLimit }) =>
      gapLimit === undefined ? phraseLength : `${phraseLength}≤${gapLimit}`,
    )
    .join(" · ");
}

/** MB/GB, one decimal (plan lab-routes-refined S3; moved out of
 * lab.corpora.index.tsx unchanged so Audiobooks/Epub share it). */
export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${mb.toFixed(1)} MB`;
}
