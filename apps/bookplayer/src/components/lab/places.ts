/**
 * The places of one book, as the lab lists them: every span and every gap, in
 * the order they are heard. Pure: no React.
 */

import { activeTokenAt } from "@prosodio/align/browser";
import type { AlignmentArtifact } from "@prosodio/align/browser";
import { audioBarAt, gapSizeIndex } from "@prosodio/align/evaluation";
import { excerpt } from "@prosodio/align/excerpt";
import type { WordsInText } from "@prosodio/align/excerpt";

import type { PreparedAlignment } from "#/lib/alignment-client";
import { visitTimeFor, visitTimeWithin } from "#/lib/player-visit";

type Match = AlignmentArtifact["match"];
type Gap = Match["gaps"][number];

export interface Place extends Gap {
  /** The step that matched it; null for a gap. */
  step: number | null;
}

export function placesOf({
  spans,
  gaps,
}: Pick<Match, "spans" | "gaps">): Array<Place> {
  return [...spans, ...gaps.map((gap) => ({ ...gap, step: null }))].sort(
    // A gap with only ebook words comes before the span at the same word.
    (a, b) => a.vttStart - b.vttStart || a.epubStart - b.epubStart,
  );
}

// GAPS OF ONE BAR

/** The gaps with a word in this bar of audio. */
export function gapsInAudioBar(
  places: ReadonlyArray<Place>,
  { tokenStart }: Pick<PreparedAlignment, "tokenStart">,
  bar: number,
  secondsPerBar: number,
): Array<Place> {
  return places.filter(
    ({ step, vttStart, vttEnd }) =>
      step === null &&
      tokenStart
        .slice(vttStart, vttEnd)
        .some((timeSec) => audioBarAt(timeSec, secondsPerBar) === bar),
  );
}

/** The gaps of this entry of `gapSizes`. Those with only ebook words have no
 * size there: they add nothing to its bar. */
export function gapsOfSize(
  places: ReadonlyArray<Place>,
  size: number,
): Array<Place> {
  return places.filter(
    ({ step, vttStart, vttEnd }) =>
      step === null &&
      vttEnd > vttStart &&
      gapSizeIndex(vttEnd - vttStart) === size,
  );
}

// ONE PLACE

/** When its first word is heard; for a gap at the end with only ebook words,
 * the end of the last cue. */
export function placeTime(
  { vttStart }: Place,
  { tokenStart, artifact }: PreparedAlignment,
): number {
  return tokenStart[vttStart] ?? artifact.vtt.cues.endSec.at(-1) ?? 0;
}

/**
 * Where to open the player to see a place. The ebook only moves to a matched
 * word, so a gap opens on the last one before it, or at the start of the book
 * on the first one after it. A word can be too short to be the active one at
 * the time a link opens; then it is the next one that counts.
 *
 * A transcript can run past the end of the audio. The player takes no visit
 * there, so such a place opens on the last matched word that can be heard. With
 * no such word, the time is the place's own, where a link may not be possible.
 */
export function placeVisitTime(
  place: Place,
  prepared: PreparedAlignment,
  audioSec: number | null,
): number {
  const { tokenStart, tokenEnd, epubSeq } = prepared;
  const showsInEbook = (word: number) => {
    const at = visitTimeFor(tokenStart[word]!);
    if (visitTimeWithin(at, audioSec) === undefined) return false;
    return (epubSeq[activeTokenAt(tokenStart, tokenEnd, at)] ?? -1) >= 0;
  };
  for (const word of wordsToOpenOn(place, tokenStart.length)) {
    if (epubSeq[word]! >= 0 && showsInEbook(word)) return tokenStart[word]!;
  }
  return placeTime(place, prepared);
}

/** Its own words, then those before it, nearest first, then those after it. */
function* wordsToOpenOn(
  { vttStart, vttEnd }: Place,
  length: number,
): Generator<number> {
  for (let word = vttStart; word < vttEnd; word++) yield word;
  for (let word = vttStart - 1; word >= 0; word--) yield word;
  for (let word = vttEnd; word < length; word++) yield word;
}

/** Words shown on each side of a place. */
const CONTEXT_WORDS = 5;
/** A longer place is shown by this many words at its start and at its end. */
const END_WORDS = 10;

export function placeText(place: Place, { artifact }: PreparedAlignment) {
  const { vttStart, vttEnd } = place;
  const words = transcriptWords(artifact.vtt);
  if (vttEnd - vttStart <= 2 * END_WORDS) {
    return excerpt(words, vttStart, vttEnd, CONTEXT_WORDS);
  }
  const first = excerpt(words, vttStart, vttStart + END_WORDS, CONTEXT_WORDS);
  const last = excerpt(words, vttEnd - END_WORDS, vttEnd, CONTEXT_WORDS);
  return {
    before: first.before,
    matched: `${first.matched} … ${last.matched}`,
    after: last.after,
  };
}

function transcriptWords({
  cues,
  tokens,
}: AlignmentArtifact["vtt"]): WordsInText {
  return {
    length: tokens.cueIndex.length,
    at(word) {
      const source = tokens.cueIndex[word]!;
      return {
        source,
        text: cues.text[source]!,
        start: tokens.charStart[word]!,
        end: tokens.charEnd[word]!,
      };
    },
  };
}
