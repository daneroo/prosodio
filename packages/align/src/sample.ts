import type { BookAlignment } from "./align-book.ts";
import type { MatchedSpan, WordRanges } from "./contracts.ts";
import type { DrawnMatch, Excerpt } from "./draw.ts";
import { isEnglish } from "./evaluation.ts";
import { computeGaps } from "./reconcile.ts";

/**
 * Draws matches of one step at random, for someone to judge. Pure: alignments
 * in, matches with their texts out.
 *
 * Every span gets a number made from the seed and its own id, and the lowest
 * ones are drawn. So every span is equally likely, the order in which the books
 * come doesn't matter, and a larger draw starts with the smaller one's matches.
 */

export interface DrawSettings {
  /** The step the matches come from, from 1. */
  step: number;
  seed: number;
  /** How many matches to draw. */
  count: number;
}

/** One book's part: as many of its matches as the whole draw could need. */
export interface BookDraw {
  /** Only English books take part. */
  english: boolean;
  /** All its spans of the step, drawn or not. */
  spans: number;
  matches: DrawnMatch[];
}

/** Words shown on each side of a match. */
export const contextWords = 30;

export function drawFromBook(
  book: { id: string; base: string },
  { vtt, epub, spans }: Pick<BookAlignment, "vtt" | "epub" | "spans">,
  { step, seed, count }: DrawSettings,
): BookDraw {
  if (!isEnglish(vtt.provenance)) {
    return { english: false, spans: 0, matches: [] };
  }
  const received = computeGaps(
    spans.filter((span) => span.step < step),
    { vttLength: vtt.words.length, epubLength: epub.tokens.length },
  );
  const found = spans
    .filter((span) => span.step === step)
    .map((span) => ({ id: matchId(book.id, span), span }));
  const matches = lowest(found, seed, count).map(({ id, span }): DrawnMatch => {
    const gap = received.find((g) => contains(g, span))!;
    return {
      id,
      bookId: book.id,
      base: book.base,
      timeSec: vtt.words[span.vttStart]!.timeSec,
      gap: {
        vttWords: gap.vttEnd - gap.vttStart,
        epubWords: gap.epubEnd - gap.epubStart,
      },
      vtt: excerpt(transcriptWords(vtt), span.vttStart, span.vttEnd),
      epub: excerpt(ebookWords(epub), span.epubStart, span.epubEnd),
    };
  });
  return { english: true, spans: found.length, matches };
}

/** The whole draw, in random order. */
export function mergeDraws(
  books: readonly BookDraw[],
  { seed, count }: Pick<DrawSettings, "seed" | "count">,
): DrawnMatch[] {
  return lowest(
    books.flatMap((book) => book.matches),
    seed,
    count,
  );
}

/** The same match has the same id in every draw, whatever step found it. */
function matchId(bookId: string, span: MatchedSpan): string {
  return `${bookId}-${span.vttStart}-${span.vttEnd}-${span.epubStart}`;
}

function contains(gap: WordRanges, span: WordRanges): boolean {
  return gap.vttStart <= span.vttStart && span.vttEnd <= gap.vttEnd;
}

// RANDOM NUMBERS

function lowest<Item extends { id: string }>(
  items: readonly Item[],
  seed: number,
  count: number,
): Item[] {
  return items
    .map((item) => ({ item, number: randomNumber(`${seed} ${item.id}`) }))
    .sort((a, b) => a.number - b.number || (a.item.id < b.item.id ? -1 : 1))
    .slice(0, count)
    .map(({ item }) => item);
}

/**
 * A whole number below 2^53 that looks random but always is the same for the
 * same text (the cyrb53 hash, public domain).
 */
function randomNumber(text: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

// TEXTS

/** The words of one side, and the texts they were cut from. */
interface WordsInText {
  length: number;
  /** Where a word stands: which text (cue or section), and offsets into it. */
  at(word: number): {
    source: number;
    text: string;
    start: number;
    end: number;
  };
}

function transcriptWords({ words, cues }: BookAlignment["vtt"]): WordsInText {
  return {
    length: words.length,
    at(word) {
      const { cueIndex, charStart, charEnd } = words[word]!;
      const { text } = cues[cueIndex]!;
      return { source: cueIndex, text, start: charStart, end: charEnd };
    },
  };
}

function ebookWords({ tokens, spineDocs }: BookAlignment["epub"]): WordsInText {
  return {
    length: tokens.length,
    at(word) {
      const { spineIndex, tokenIndex } = tokens[word]!;
      const { visibleText, normalized } = spineDocs[spineIndex]!;
      const { rawStart, rawEnd } = normalized.tokens[tokenIndex]!;
      return {
        source: spineIndex,
        text: visibleText,
        start: rawStart,
        end: rawEnd,
      };
    },
  };
}

/** The words [start, end) as they were written, and some on either side. */
function excerpt(words: WordsInText, start: number, end: number): Excerpt {
  const first = Math.max(0, start - contextWords);
  const last = Math.min(words.length, end + contextWords);
  return {
    before: join(words, first, start) + between(words, start),
    matched: join(words, start, end),
    after: between(words, end) + join(words, end, last),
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
