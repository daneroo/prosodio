# Align

Sparse VTT–EPUB alignment: high-confidence anchors connecting a Whisper
transcript's word positions and times to EPUB text positions. An ordered list of
matching steps (`steps` in
[`packages/align/src/config.ts`](../../packages/align/src/config.ts)): each one
matches phrases that occur once on both sides, the first in the whole book, the
others inside the gaps left, without touching an earlier match. Steps with short
phrases only run in small gaps. Design:
[`thoughts/design/epoch4-alignment-design.md`](../../thoughts/design/epoch4-alignment-design.md).

This app is the CLI (`@prosodio/align-cli`): listing books, aligning them,
comparing lists of steps, measuring what a step matches by chance, and drawing
matches to judge. The engine lives in [`packages/align`](../../packages/align)
(`@prosodio/align`), shared with `apps/bookplayer` (the app-dir rename is
deferred debt, BACKLOG `align-cli-rename`). The numbers it prints
([`evaluation.ts`][evaluation]) and the worker processes that make them
([`runner.ts`][runner]) live there too.

[evaluation]: ../../packages/align/src/evaluation.ts
[runner]: ../../packages/align/src/runner.ts
[chance]: ../../packages/align/src/chance.ts

## TODO

- Decide the `linear="no"` default on the private corpus.

## Operations

From this folder:

```bash
bun run align                         # full run of every root
bun run align -r private              # one root (fixtures | private | all)
bun run align -s "culture banks"      # some books (AND, case-insensitive)
bun run align --list                  # books, and why others can't be aligned
bun run align --compare shipped 6     # two lists of steps, before and after
bun run align --compare 6,4 shipped   # a list of your own against the shipped
bun run align --compare 6,4 6,4,3:60  # a third step: 3 words, gaps up to 60
bun run align --chance                # each step's chance rate, by gap size
bun run align --chance 6,4,2:20       # the same for a list of your own
bun run align -r private --sample 3   # a new draw of matches from step 3
bun run align --draws                 # the draws, and how far their judging is
bun run align --exclude-nonlinear     # linear="no" comparison baseline
```

- **Full run**: every book of a root with the shipped steps, like "Run all" on
  the lab's alignment page. It writes one results file per root,
  `data/align/<root>.results.json`, replaced in one move once every book is
  done. It holds counts per book and no text from the books, but it names them,
  so it is private (root `docs/privacy.md`). Delete it freely; the next full run
  makes it again.
- **Some books** (`-s`, `--exclude-nonlinear`): the same numbers on screen, and
  the results file stays as it was.
- **Compare**: runs both lists on the same words and shows each book that
  changed, in red where VTT coverage falls. It writes nothing.
- **Chance rate** (`--chance`): each gap a step receives also gets the ebook
  text of another gap of the same book with the same two widths; step 1 gets
  another book's. It counts the words matched with both. Gaps too small for a
  phrase aren't counted. Where too few gaps (for step 1, books) had such a
  partner, it says "not available". Books with a low VTT coverage are left out,
  as probably paired with the wrong EPUB. The limits are in
  [`chance.ts`][chance]. It writes nothing.
- **Draw** (`--sample <step>`, `--count`, `--seed`): matches of one step, drawn
  at random across the English books. The same seed, count and books give the
  same matches. A draw is never overwritten: drawing again takes a new seed.

### Judging a draw

A draw is a folder, `data/align/draws/<root>-step-<n>-seed-<s>/`. It holds text
from the books, so it is private. Verdicts can't be computed again, so everyone
writes only their own file:

- `draw.json`: the matches, never changed. Each has an `id`, the book, the time,
  the size of the gap it was found in, and both texts with some words around.
- `<judge>.json`: one judge's verdicts. A judge reads `draw.json` and no other
  file, then writes this one. A wrong match needs a `cause`, in a few words that
  are the same for the same cause; `doubt` says why the judge isn't sure.
- `ruling.json`: Daniel's, in the same form, for the matches that need one.

```json
{
  "<id>": { "verdict": "right" },
  "<other id>": { "verdict": "wrong", "cause": "<cause>", "doubt": "<why>" }
}
```

The lab's sample page (`/lab/alignment/sample`) shows the matches with their
verdicts. It calls a match by its number, counted from 1 in `draw.json`:
`jq -r '.matches[17 - 1].id' draw.json` gives the id of #17.

`--draws` says how many matches each judge has done, and which files don't
follow this form, but not what the verdicts are. `--draws <judge>` also says
what is wrong with that judge's file.

The headline VTT coverage counts English books only: those transcribed with an
English-only model.

Quality gate: root `bun run ci` (from the repo root) — no app-local check
scripts.

`reports/` holds the per-book reports of older versions, with a git history of
its own. Nothing writes there any more.

## Setup

`bun install` from the repo root. The roots come from
[`packages/config`](../../packages/config), as in the bookplayer. Missing roots
are skipped with a warning. Algorithm parameters live with the engine
([`packages/align/src/config.ts`](../../packages/align/src/config.ts)).

## Context

- Inputs: the books of the library scan
  ([`packages/corpus`](../../packages/corpus)) that have both a transcript and
  an EPUB, the same books and files as in the player and the lab.
- EPUB text: epub-ts archive + jsdom (always; no LinkeDOM hybrid), spine order,
  `head`/`script`/`style` excluded, block-boundary separators.
- The committed Alice triplet is the public end-to-end fixture — deliberately
  hard: the narration reads the full Gutenberg #11 text, the EPUB is the
  abridged illustrated #19033 retelling.
