/** What counts as worse between two runs of `bun run ci:private`. */

export interface Counts {
  tokens: number;
  failed: number;
}

export interface BookResult {
  id: string;
  name: string;
  /** Words matched to the audio, each checked against the word spoken. */
  matched: Counts;
  /** Every word of the ebook. */
  all: Counts;
  /** Set when the book could not be checked at all. */
  error?: string;
}

export interface Run {
  commit: string;
  finishedAt: string;
  books: Array<BookResult>;
}

/** A book may lose this share of its words before it counts as worse. */
const WORD_LOSS_ALLOWED = 0.01;

/** What got worse in a book since the accepted run. A book that is new since
 *  then has to be clean. */
export function worse(
  old: BookResult | undefined,
  book: BookResult,
): Array<string> {
  if (book.error !== undefined) {
    return old?.error === undefined ? [`${book.error}`] : [];
  }
  return (["matched", "all"] as const).flatMap((kind) => {
    const was = old?.error === undefined ? old?.[kind] : undefined;
    const is = book[kind];
    const lines: Array<string> = [];
    if (is.failed > (was?.failed ?? 0)) {
      lines.push(
        `${is.failed} of ${is.tokens} ${kind} words fail, was ${was?.failed ?? 0}`,
      );
    }
    if (is.tokens < (was?.tokens ?? 0) * (1 - WORD_LOSS_ALLOWED)) {
      lines.push(`${is.tokens} ${kind} words, was ${was?.tokens}`);
    }
    if (is.tokens === 0 && was?.tokens !== 0) {
      lines.push(`no ${kind} words at all`);
    }
    return lines;
  });
}
