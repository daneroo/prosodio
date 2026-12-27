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

/** MB/GB, one decimal (plan lab-routes-refined S3; moved out of
 * lab.corpora.index.tsx unchanged so Audiobooks/Epub share it). */
export function formatBytes(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${mb.toFixed(1)} MB`;
}
