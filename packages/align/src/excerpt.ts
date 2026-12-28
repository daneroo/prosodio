/**
 * A run of words with some around it, read from the texts they were cut from,
 * so that the punctuation stays.
 */

/** Put together, the parts read on. */
export interface Excerpt {
  before: string;
  matched: string;
  after: string;
}

/** The words, and the texts they were cut from. */
export interface WordsInText {
  length: number;
  /** Where a word stands: which text it is in, and offsets into it. */
  at(word: number): {
    source: number;
    text: string;
    start: number;
    end: number;
  };
}

/** The words [start, end) as they were written, and up to `around` more on
 * either side. Without any words, what is written there is in `before`. */
export function excerpt(
  words: WordsInText,
  start: number,
  end: number,
  around: number,
): Excerpt {
  const first = Math.max(0, start - around);
  const last = Math.min(words.length, end + around);
  return {
    before: join(words, first, start) + between(words, start),
    matched: join(words, start, end),
    after: (end > start ? between(words, end) : "") + join(words, end, last),
  };
}

function join(words: WordsInText, start: number, end: number): string {
  let joined = "";
  for (let word = start; word < end; word++) {
    if (word > start) joined += between(words, word);
    const { text, start: from, end: to } = words.at(word);
    joined += text.slice(from, to);
  }
  return joined;
}

/** What is written between a word and the one before it, on one line. */
function between(words: WordsInText, word: number): string {
  if (word === 0 || word === words.length) return "";
  const previous = words.at(word - 1);
  const next = words.at(word);
  const written =
    previous.source === next.source
      ? next.text.slice(previous.end, next.start)
      : `${previous.text.slice(previous.end)} ${next.text.slice(0, next.start)}`;
  return written.replace(/\s+/g, " ");
}
