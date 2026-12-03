/**
 * Name shortening and formats for the transcribe TUI: pure functions, no
 * drawing. Their rules are tuned values from the prototype (spec #86).
 */

/**
 * Shorten "Author - Series NN - Title" to `width` by its " - " parts:
 * 1. middle parts shrink first, keeping their end (where the series number
 *    is), down to 6 characters each;
 * 2. then the author drops first names word by word, down to "…Lastname";
 * 3. then the title's end is cut.
 * A name without " - " is cut in the middle.
 */
export function shortenName(name: string, width: number): string {
  if (name.length <= width) return name;
  if (width < 4) return name.slice(0, width);
  const parts = name.split(" - ");
  if (parts.length === 1) {
    const head = Math.ceil((width - 1) * 0.4);
    return (
      name.slice(0, head) + "…" + name.slice(name.length - (width - 1 - head))
    );
  }
  const keepEnd = (part: string, n: number) =>
    part.length <= n
      ? part
      : "…" + part.slice(part.length - Math.max(0, n - 1));
  const len = () => parts.join(" - ").length;
  for (let i = 1; i < parts.length - 1 && len() > width; i++) {
    parts[i] = keepEnd(
      parts[i]!,
      Math.max(MIDDLE_PART_MIN, parts[i]!.length - (len() - width)),
    );
  }
  const words = parts[0]!.split(" ");
  while (len() > width && words.length > 1) {
    words.shift();
    parts[0] = "…" + words.join(" ");
  }
  const joined = parts.join(" - ");
  return joined.length <= width ? joined : joined.slice(0, width - 1) + "…";
}

/** A middle part never shrinks below this many characters. */
const MIDDLE_PART_MIN = 6;

/** Pad to `width`, or cut with "…" when longer. */
export function fit(text: string, width: number): string {
  return text.length <= width
    ? text + " ".repeat(width - text.length)
    : text.slice(0, Math.max(0, width - 1)) + "…";
}

/** Right-align in `width`, cutting when longer. */
export function alignRight(text: string, width: number): string {
  return text.length >= width
    ? text.slice(0, width)
    : " ".repeat(width - text.length) + text;
}

/** Bytes as `67.5G` from 1 GiB up, else `512M`. */
export function formatSize(bytes: number): string {
  return bytes >= 2 ** 30
    ? `${(bytes / 2 ** 30).toFixed(1)}G`
    : `${Math.round(bytes / 2 ** 20)}M`;
}

/** ISO 8601 date (UTC) of an epoch-ms time: `2024-03-01`. */
export function formatIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** ISO 8601 time (UTC) of an epoch-ms time, to the minute:
 * `2026-12-03T02:07Z`. */
export function formatIsoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16) + "Z";
}

/** Go-style duration without seconds, rounded to the minute: `12h23m`, `45m`. */
export function formatHm(sec: number): string {
  const m = Math.round(sec / 60);
  return m >= 60
    ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}m`
    : `${m}m`;
}

/** Go-style duration with seconds: `5m12s`, `1h02m03s`, `7s`. */
export function formatHms(sec: number): string {
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}h${two(m)}m${two(s)}s` : m ? `${m}m${two(s)}s` : `${s}s`;
}

/** Integer with thousands separators: `1,001`. */
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
