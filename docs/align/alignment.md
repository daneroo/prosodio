# Alignment

A **span** is a run of transcript words matched to ebook words. A **gap** is the
unmatched text between spans or at either end. Either side can be empty.

Each matching step ([set in config.ts](../../packages/align/src/config.ts)) adds
spans without changing earlier matches. Its phrase must occur exactly once on
each side.

| Step | Phrase  | Unique within | Where to look       |
| ---- | ------- | ------------- | ------------------- |
| 1    | 6 words | whole book    | whole book          |
| 2    | 4 words | its gap       | every remaining gap |
| 3    | 3 words | its gap       | gaps up to 60 words |
| 4    | 2 words | its gap       | gaps up to 10 words |

Both limits count words on the gap's **longer side**. Short phrases match by
chance more often in larger gaps. If Whisper hears “Mira ran past Niko” as
“Meera ran past Nico”, step 4 can match **ran past** in that four-word gap.

```mermaid
flowchart LR
  words["Both texts"] --> find["Find unique phrases"] --> order["Keep strict order"] --> extend["Extend matches"] --> spans["Spans"]
  spans -->|"Next step in gaps"| find
```

The [matcher](../../packages/align/src/matcher.ts) keeps the largest set of
phrases in strict order, always forward in both texts, and extends them while
words agree. No word is used twice. A gap costs the word highlight. A wrong
match can move the ebook to the wrong place.

## Why these steps

**VTT coverage** is the share of transcript words matched. Wrong matches raise
it too, so two separate checks go with it:

- **Chance rate**: how often a step would match words by coincidence. A program
  measures it, no LLM. Each gap gets the ebook words of another gap in the same
  book, with as many words on both sides. Step 1 has no gaps, so each book gets
  another book's words. The rate is the words that still match, per 100 matched
  with the right text. It covers all English books but 4 likely wrong pairs, and
  shows where a gap limit should lie. It isn't the share of wrong matches.
- **Judged wrong**: how many of a step's real matches are wrong. For steps 3 and
  4, 200 each were drawn at random. Two LLMs, Opus and Astra, separately read
  each one in both texts. Daniel ruled on the three they doubted or disagreed
  on.

| Step | Words added | VTT coverage after | Chance rate | [Judged wrong](https://github.com/daneroo/prosodio/issues/124) | Share wrong (95% interval) |
| ---- | ----------- | ------------------ | ----------- | -------------------------------------------------------------- | -------------------------- |
| 1    | 41,058,821  | 89.94%             | 0.02%       | not judged                                                     | —                          |
| 2    | 860,814     | 91.82%             | 0.06%       | not judged                                                     | —                          |
| 3    | 292,930     | 92.47%             | 0.05%       | 1 of 200                                                       | 0.01% to 2.8%              |
| 4    | 203,709     | 92.91%             | 0.24%       | 2 of 200                                                       | 0.1% to 3.6%               |

The commands run in `apps/align`. There are three kinds of run:

| Run                        | What it is for                                                                                 | What it writes                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `bun run align -r private` | Full run: align every private book with the shipped steps, for words and VTT coverage per step | The results file, which the lab shows at `/lab/alignment` |
| `… --compare 6,4 shipped`  | Run two lists of steps on the same books, to see what the second gains or loses                | Nothing                                                   |
| `… --chance`               | Measure the chance rate per step and gap size, for the shipped steps or a list you give        | Nothing                                                   |

A list of steps gives the phrase lengths in order, each with an optional gap
limit after a colon. So `6,4,3:60,2:10` means 6 words, then 4, then 3 in gaps up
to 60 words, then 2 in gaps up to 10. `shipped` stands for the list in
`config.ts`, the one the player uses. For all options, see
`bun run align --help` and the [README](../../apps/align/README.md#operations).
Below, a flag alone goes after `bun run align -r private`.

Steps 3 and 4 cut audio in gaps over five seconds from 100.4 to 80.1 hours. No
book lost VTT coverage. No earlier word pair changed (`--compare 6,4 shipped`).

Of 347 private books on 2026-12-27 we count the 343 English ones. Study figures
come from 330 to 339 books on 2026-12-26
([Opus](https://github.com/daneroo/prosodio/blob/a93b109843429ee38408b7c1b9cde76bc19117b0/thoughts/design/alignment-improvement-opus-5.6.html),
[Astra](https://github.com/daneroo/prosodio/blob/a93b109843429ee38408b7c1b9cde76bc19117b0/thoughts/design/alignment-improvement-astra-6.3.html)).

Only 0.9% of six-word ebook phrases repeat (study). Step 3's chance rate
(`--chance`) rises from 0.03% in gaps of 6–10 words to 0.20% at 11–20 and 3.44%
at 21–60 (few gaps). Step 4's rate is 0.34% at 6–10 and would be 1.51% at 11–20
(`--chance 6,4,3:60,2:20`).

### What the [judging](https://github.com/daneroo/prosodio/issues/124) found on 2026-12-27

Wrong matches are rare. The intervals can't distinguish 1 in 100 from 1 in
1,000. The question for each match was whether the narrator was reading that
ebook word then. Neither judge listened, so errors that look right go unseen.

Only 4 of step 3's 200 came from gaps over 20 words. One judge found none wrong
in 100 more from those gaps. Searching all books found 12 there and 32 in total
across steps 3 and 4 (a lower bound out of about 199,000).

| Cause                                                                                               | Step 3 | Step 4 | What the listener sees                                                                             |
| --------------------------------------------------------------------------------------------------- | ------ | ------ | -------------------------------------------------------------------------------------------------- |
| Spoken credits match the author's name on a contents or copyright page                              | 12     | 0      | Wrong page for 10 to 87 seconds before the story starts                                            |
| The sentence differs in wording or order, or was misheard. The same two or three words occur nearby | 4      | 16     | About 20 to 250 words off in step 3, 1 to 8 in step 4. The next match corrects it within 9 seconds |

A search also found about ten spoken credits wrongly matched in step 2.

### Tried and rejected

Neither cause comes from gap size. Tighter limits cost many words per known
error removed (judging). Extending step 4 to 20 words buys little at a 1.51%
chance rate in gaps of 11–20 words, though all 40 matches read looked right
(study).

| Change                                                  | Result                                                                                            | Source                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Step 3 up to 20 words                                   | Lose 6,831 words to remove 12 of 32 known errors                                                  | `--compare shipped 6,4,3:20,2:10`, errors from the judging |
| Step 4 up to 5 words                                    | Lose 81,543 words to remove 14 of 32                                                              | `--compare shipped 6,4,3:60,2:5`, errors from the judging  |
| Step 4 up to 20 words                                   | +0.03 points of VTT coverage, 4.3 fewer hours in gaps over five seconds                           | `--compare shipped 6,4,3:60,2:20`                          |
| Single words                                            | +0.31 points at a 10.4% chance rate                                                               | Study                                                      |
| Start with 5 or 8 words                                 | Same VTT coverage, no book shifts by more than 0.2 points                                         | Study                                                      |
| Edit distance across a gap                              | Nearly the same runs of two or more words as two-word phrases, 10.9% chance rate for single words | Study                                                      |
| Choose phrases from the middle out, not the largest set | One bad early choice can discard good phrases around it                                           | Unmeasured                                                 |

### Why the headline is English only

The headline counts books transcribed with an English-only model. The other 4
(French or Italian, multilingual model) match less. Four are too few to isolate
the effect of language, model or book, so they would blur what a matcher change
did. Full runs and comparisons flag them and give both totals.

### How to judge the next step

Use the same transcripts: [a larger Whisper model](../transcribe/word-align.md)
raises VTT coverage too.

1. **Gain.** No book may lose VTT coverage or change earlier word pairs.
2. **Chance rate**, by gap size. It shows where the gap limit should lie.
3. **Judge** a random sample of its matches. Find each error's cause and search
   all books for it. There is no tool for this today
   ([what may come next](#what-may-come-next), 5).

```bash
cd apps/align
# Try step 4 up to 20 words.
bun run align -r private --compare shipped 6,4,3:60,2:20
bun run align -r private --chance 6,4,3:60,2:20
# After changing config.ts: refresh totals for the lab and this page.
bun run align -r private
```

## What may come next

Ideas, in the order they look worth trying. Over half the unmatched words are in
gaps of one or two words (`bun run align -r private`). Even the best choice of
identical words in each gap after step 2 would reach only 93.29% VTT coverage
(study).

1. **One-for-one differences** like grey / gray and repeatedly misheard names.
   Sound alone is risky (same sound: 2.9% chance rate with similar spelling,
   9.3% without, study). In gaps of one word per side, pairs learned in each
   book's first half gave the printed word 95,984 of 97,703 times they applied
   in the second (study).
   - Check short matches against the words around them. That could catch many
     wrong matches where the sentence differs. Include step 4 matches that an
     overlap shortened to one word.
   - Highlight a differing word when its neighbors fix its place, but count it
     apart from matched words.
2. **Label long gaps** as credits, interviews, repeated audio or a wrong EPUB.
   Keep spoken credits from matching contents and copyright pages.
3. **Grouped words** (sand bank / sandbank) need format and player changes
   because spans have equal word counts on both sides. About 72% of words that
   are the same but written differently need grouping (study).
4. **Footnotes read out of place.** Detect first, then handle separately to keep
   strict order. Estimated gain at most 0.3 points (study).
5. **Judging that can be repeated.** The judging of steps 3 and 4 can't be: Opus
   and Astra each read all 400 matches in one chat and listed only the
   exceptions, so "right" was the default. Nothing tested how many wrong matches
   they would miss. Make it a program that asks a language model, possibly a
   local one, about one match at a time and gets an explicit verdict for each.
   - Test the judge first, on judged matches mixed with known errors.
   - Running it again, or with another good judge, should lead to the same
     conclusion, not to the same verdict on every match.
   - It could then judge more matches than people can read, and steps 3 and 4
     again.
   - The first version drew matches at random and had a page to go through them.
     It was removed after the judging; it can be
     [found in Git](https://github.com/daneroo/prosodio/blob/d978a15838e6a40b19ffeb4d9a833434adf24c91/packages/align/src/sample.ts).
