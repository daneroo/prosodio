/**
 * Links in the book's text: where a click on one leads. Pure: plain strings
 * in, a decision out; the ebook panel supplies the link's href, its
 * document's base URL and the spine.
 *
 * epub.js displays these links itself and fails silently when the file is
 * missing; the ebook panel intercepts them instead, so they pass the ebook
 * navigation gate and a dead one can say so. No target repair: the link is
 * read as written, against its own document. Whether its anchor exists is
 * the ebook panel's check: it needs the file's document.
 */

/** One spine item, as epub.js lists it. */
export interface SpineEntry {
  /** What `rendition.display` takes. */
  href: string;
  /** The section's URL, the base its own links resolve against. */
  url: string;
}

export type TextLinkTarget =
  /** Leaves the book (web, mail): left to the browser. */
  | { kind: "external" }
  /** A file in the spine, as epub.js writes its href, and the decoded
   * fragment (null = the start of the file). */
  | { kind: "in-book"; spineHref: string; anchor: string | null }
  /** Nothing in the spine: the file doesn't exist, or the href can't parse. */
  | { kind: "dead" };

const EXTERNAL_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const decodedPath = (url: URL) => decoded(url.pathname);

export function resolveTextLink(
  href: string,
  baseUrl: string,
  spine: ReadonlyArray<SpineEntry>,
): TextLinkTarget {
  let url: URL;
  let base: URL;
  try {
    base = new URL(baseUrl);
    url = new URL(href, base);
  } catch {
    return { kind: "dead" };
  }
  if (url.origin !== base.origin) {
    // Any other scheme (javascript:, data:, …) is never followed.
    return EXTERNAL_PROTOCOLS.has(url.protocol)
      ? { kind: "external" }
      : { kind: "dead" };
  }
  const path = decodedPath(url);
  for (const entry of spine) {
    let entryUrl: URL;
    try {
      entryUrl = new URL(entry.url, base);
    } catch {
      continue;
    }
    if (decodedPath(entryUrl) === path) {
      const fragment = url.hash.slice(1);
      return {
        kind: "in-book",
        spineHref: entry.href,
        anchor: fragment === "" ? null : decoded(fragment),
      };
    }
  }
  return { kind: "dead" };
}
