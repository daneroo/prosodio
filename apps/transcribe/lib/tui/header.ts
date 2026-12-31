/**
 * The header box's contents: the logo title and the Books and Clean lines,
 * each with a short form for narrow panes.
 */

import { C, LOGO_RUST, type Seg, s, segLen } from "./draw.tsx";
import { formatCount, formatSize } from "./format.ts";
import type { LibraryTotals, Storage } from "./library.ts";

/** The logo, a pilcrow and a sound wave, then the app's name. */
export const LOGO: Seg[] = [
  s(" ¶) ", LOGO_RUST, true),
  s("Prosodio Transcribe ", C.text, true),
];

const keySeg = (k: string) => s(k, C.key, true);
const label = (t: string) => s(` ${t.padEnd(6)}`, C.dim, true);
const count = (n: number) => s(formatCount(n), C.text, true);

/** The Books and Clean lines, each as [full, short]. The Books totals
 * describe the whole library, never the filtered list. */
export function headerLines({
  totals,
  untranscribedWithEbook,
  storage,
  autoClean,
}: {
  totals: LibraryTotals;
  untranscribedWithEbook: number;
  storage: Storage;
  autoClean: boolean;
}): Array<[Seg[], Seg[]]> {
  const books: Seg[] = [
    label("Books"),
    s("m4b ", C.dim),
    count(totals.m4b),
    s("  ·  epub ", C.dim),
    count(totals.epub),
    s("  ·  vtt ", C.dim),
    count(totals.vtt),
    s("  ·  epub&!vtt ", C.dim),
    count(untranscribedWithEbook),
  ];
  const auto = s(
    autoClean ? "on" : "off",
    autoClean ? C.green : C.yellow,
    true,
  );
  const { cache, work } = storage;
  const clean: Seg[] = [
    label("Clean"),
    s("cache ", C.dim),
    s(`${cache.count} files ${formatSize(cache.bytes)}`),
    s("  ·  work ", C.dim),
    s(`${work.count} runs ${formatSize(work.bytes)}`),
    s("   "),
    keySeg("X"),
    s(" clean now", C.dim),
    s("   "),
    keySeg("T"),
    s(" auto-clean ", C.dim),
    auto,
  ];
  const cleanShort: Seg[] = [
    label("Clean"),
    s(`${formatSize(cache.bytes)} · ${formatSize(work.bytes)}  `),
    keySeg("X"),
    s(" clean  ", C.dim),
    keySeg("T"),
    s(" auto ", C.dim),
    auto,
  ];
  // Short: m4b and epub. (The prototype kept one more segment, the "vtt"
  // label without its count.)
  const booksShort = books.slice(0, 5);
  return [
    [books, booksShort],
    [clean, cleanShort],
  ];
}

/** The full form when it fits `w`, else the short one. */
export const pickFit = ([full, short]: [Seg[], Seg[]], w: number) =>
  segLen(full) <= w ? full : short;
