# Alignment

How the words of a transcript are matched to the words of its ebook.

## What it does

The matcher gets two lists of words: the transcript's, in the order they are
heard, and the ebook's, in the order they are printed. Words are lowercased and
split at punctuation, hyphens and apostrophes. It never sees the audio, the
times or the meaning.

It runs a list of matching steps. Each step does the same thing, with a shorter
phrase, in the gaps the steps before it left:

```mermaid
flowchart LR
  words["Transcript words<br/>and ebook words"] --> unique["Find phrases that<br/>occur exactly once<br/>on each side"]
  unique --> order["Keep the most that<br/>are in the same order<br/>on both sides"]
  order --> extend["Extend each while<br/>the words on both<br/>sides are the same"]
  extend --> spans["Spans:<br/>matched words"]
  extend -->|"in the gaps left:<br/>next step,<br/>shorter phrase"| unique
```

| Step | Phrase  | Must be unique within | Runs in             |
| ---- | ------- | --------------------- | ------------------- |
| 1    | 6 words | the whole book        | the whole book      |
| 2    | 4 words | its gap               | every gap           |
| 3    | 3 words | its gap               | gaps up to 60 words |
| 4    | 2 words | its gap               | gaps up to 10 words |

- A gap is as large as its longer side, transcript or ebook.
- **Strict order:** from one span to the next, the position moves forward in
  both texts. Nothing crosses, and no word is used twice.
- A step only adds. It never moves or removes a span an earlier step found.
- What no step matches stays a gap. A gap is better than a guess: it only costs
  the highlight, while a wrong match moves the ebook to the wrong place.

The list of steps lives in
[`packages/align/src/config.ts`](../../packages/align/src/config.ts), the
matcher in [`matcher.ts`](../../packages/align/src/matcher.ts). The terms are in
the [glossary](../../GLOSSARY.md#transcript-and-alignment).

## Why these steps

Unless marked, numbers are from 2026-12-27, on the 343 English books of the 347
private ones, and the command that gives them is named. Run it from
`apps/align`. The chance rates leave out 4 of the 343, probably paired with the
wrong ebook.

- **(study)**: measured 2026-12-26 by one of the two studies, [Opus's][opus] or
  [Astra's][astra], on the 330 to 339 books of that day.
- **(judging)**: from the matches read on 2026-12-27, in [#124][judging].

[opus]:
  https://github.com/daneroo/prosodio/blob/a93b109843429ee38408b7c1b9cde76bc19117b0/thoughts/design/alignment-improvement-opus-5.6.html
[astra]:
  https://github.com/daneroo/prosodio/blob/a93b109843429ee38408b7c1b9cde76bc19117b0/thoughts/design/alignment-improvement-astra-6.3.html
[judging]: https://github.com/daneroo/prosodio/issues/124
[single]: https://github.com/daneroo/prosodio/issues/125

### What each step is worth

VTT coverage is the share of the transcript's words that are matched. The chance
rate is not a share of errors: it is how many words a step matches with
deliberately wrong ebook text, per 100 with the right text.

| Step | Words added | VTT coverage after | Chance rate | Judged wrong (judging) |
| ---- | ----------- | ------------------ | ----------- | ---------------------- |
| 1    | 41,058,821  | 89.94%             | 0.02%       | not judged             |
| 2    | 860,814     | 91.82%             | 0.06%       | not judged             |
| 3    | 292,930     | 92.47%             | 0.05%       | 1 of 200               |
| 4    | 203,709     | 92.91%             | 0.24%       | 2 of 200               |

- Words and VTT coverage: `bun run align -r private`
- Chance rates: `bun run align -r private --chance`
- Steps 3 and 4 together: `bun run align -r private --compare 6,4 shipped`. No
  book lost VTT coverage and no earlier word pair changed. Audio in gaps over
  five seconds fell from 100.4 to 80.1 hours.

**Why step 1 is safe:** six words are almost always unique. Only 0.9% of the
six-word phrases in the ebooks occur more than once (study).

**Why short phrases need small gaps:** the larger the gap, the likelier a short
phrase matches by chance. For step 3 the chance rate goes from 0.03% in gaps of
6 to 10 words to 0.20% at 11 to 20. At 21 to 60 it is 3.44%, on few gaps. For
two-word phrases it is 0.34% at 6 to 10 words, and would be 1.51% at 11 to 20
(`--chance 6,4,3:60,2:20`).

### What the judging says, and what it can't

Two judges read each match separately; Daniel ruled on the three they disagreed
on or doubted. The question: was the narrator reading that ebook word at that
moment?

- 1 wrong of 200 fits a true share between 0.01% and 2.8%; 2 of 200, between
  0.1% and 3.6% (95% intervals). So wrong matches are rare. It doesn't say
  whether they are 1 in 100 or 1 in 1,000.
- A random draw hardly touches rare kinds of gap: 4 of step 3's 200 came from
  gaps over 20 words. Of 100 more drawn from those gaps, read by one judge, none
  was wrong, yet the search below found 12 there (judging).
- The judges read, they didn't listen. A mistake that looks right in the text
  stays unseen.
- Steps 1 and 2 have no judged sample. Step 2 makes mistakes too: a search found
  about ten spoken credits it had matched wrongly (judging).

A search of all books for more of the same found 32 wrong matches in steps 3 and
4, out of about 199,000. That is a lower limit. They have two causes (judging):

- **Spoken credits**, 12, all in step 3: the author's name, read aloud before
  the book starts, matches a contents or copyright page. The ebook is on the
  wrong page for 10 to 87 seconds, before the story begins.
- **The sentence differs**, 4 in step 3 and 16 in step 4: the audio has other
  words than the ebook, or another order, or was misheard, and the same two or
  three words stand somewhere near: 1 to 8 words off in step 4, about 20 to 250
  in step 3. The next match corrects it within 9 seconds.

### Tried and rejected

- **Tighter gap limits.** With `--compare shipped 6,4,3:20,2:10`, step 3 stops
  at 20 words and 6,831 words are lost, for 12 of the 32 known wrong matches
  (judging). With `6,4,3:60,2:5`, step 4 stops at 5 words and 81,543 are lost,
  for 14. Neither cause comes from the size of the gap.
- **Two-word phrases in gaps up to 20 words**
  (`--compare shipped 6,4,3:60,2:20`): 0.03 points more VTT coverage, and 4.3
  fewer hours of audio in gaps over five seconds, at that 1.51% chance rate. All
  40 such matches that were read looked right (study).
- **Single words:** 0.31 points more, but a chance rate of 10.4% (study).
- **A first phrase of 5 or 8 words:** the same VTT coverage, and no book moves
  by more than 0.2 points (study).
- **Comparing the two sides of a gap by edit distance:** for runs of two or more
  words it finds nearly what two-word phrases find, but its single words have a
  chance rate of 10.9% (study).
- **Choosing the order from the middle out**, instead of looking for the largest
  ordered set: one bad early choice throws out good phrases around it. Argued,
  not measured.

### Why the headline is English only

The headline VTT coverage counts books transcribed with an English-only model.
The 4 others, in French or Italian, were transcribed with a multilingual model,
and match less. Four are too few to tell whether the language, the model or the
book is the reason, so they would only blur what a change to the matcher did.
They are marked, not left out: a full run and a comparison print both totals.

### How to judge the next step

VTT coverage alone can't decide, because wrong matches raise it too. In this
order, with a two-word limit of 20 as the example:

```bash
cd apps/align
# 1. The gain. No book may lose VTT coverage, no earlier word pair may change.
bun run align -r private --compare shipped 6,4,3:60,2:20
# 2. The chance rate by gap size. It shows where a rule gets risky,
#    not how many matches are wrong.
bun run align -r private --chance 6,4,3:60,2:20
# 3. Put the step in config.ts: a draw uses the shipped steps. Then draw.
bun run align -r private --sample 4 --count 200
# 4. Two judges, separately; then Daniel's rulings. How far are they?
bun run align --draws
# 5. The new totals, for this page and the lab.
bun run align -r private
```

- How judges write their verdicts:
  [Judging a draw](../../apps/align/README.md#judging-a-draw). To read and hear
  the matches: `/lab/alignment/sample`.
- Give every wrong match a cause, and look for that cause in all books. That
  says more than the count.
- Compare on the same transcripts. A larger Whisper model raises VTT coverage
  too: [the trial](../transcribe/word-align.md).

## What may come next

Ideas, in the order they look worth trying. More than half of the words still
unmatched are in gaps of one or two words (`bun run align -r private`), and
matching identical words can't do much more: the best choice of them in every
gap that step 2 leaves would stop at 93.29% (study).

1. **Words that differ, one for one.** Spelling variants (grey / gray), and
   names Whisper mishears the same way throughout a book. Sound can help to
   recognize them, but alone it matches by chance too often: 2.9% for words that
   sound the same and are spelled alike (study).
   - The same pair coming back in a book is a second sign. In one test, on gaps
     of one word on each side, pairs were learned from the first half of each
     book. Where one applied in the second half, it gave the printed word 95,984
     times of 97,703 (study).
   - A word that stays different, but whose neighbors fix its place, could still
     move the highlight. It would be counted apart from matched words.
   - Check a short match against the words around it. That could also catch many
     of the sentences that differ.
   - When two matches overlap, the later one is shortened. In step 4 that leaves
     15 matches of a single word (counted 2026-12-27, see [#125][single]), which
     need the same check.
2. **Labels for long unmatched stretches:** credits, interviews, repeated audio,
   a wrong EPUB. They would explain a gap instead of only counting its words as
   unmatched.
   - Keep spoken credits from matching contents and copyright pages.
3. **Grouped words** (sand bank / sandbank). A span has as many words on both
   sides, so this needs a change to the format and the player first. That goes
   for about 72% of the words that are the same but written differently (study).
4. **Footnotes read out of place.** Detect them first. The strict order stays;
   they would be a layer beside it. Worth 0.3 points at most, by an estimate
   (study).
5. **A language model as judge**, for more matches than people can read. It
   first has to pass a test on matches already judged, mixed with ones known to
   be wrong.
