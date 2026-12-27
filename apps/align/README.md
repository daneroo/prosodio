# Align

Sparse VTT–EPUB alignment: high-confidence anchors connecting a Whisper
transcript's word positions and times to EPUB text positions. An ordered list of
matching steps (`steps` in
[`packages/align/src/config.ts`](../../packages/align/src/config.ts)): each one
matches phrases that occur once on both sides, the first in the whole book, the
others inside the gaps left, without touching an earlier match. Steps with short
phrases only run in small gaps. Design:
[`thoughts/design/epoch4-alignment-design.md`](../../thoughts/design/epoch4-alignment-design.md).

This app is the CLI (`@prosodio/align-cli`): listing books, aligning them, and
comparing lists of steps. The engine lives in
[`packages/align`](../../packages/align) (`@prosodio/align`), shared with
`apps/bookplayer` (the app-dir rename is deferred debt, BACKLOG
`align-cli-rename`). The numbers it prints ([`evaluation.ts`][evaluation]) and
the worker processes that make them ([`runner.ts`][runner]) live there too.

[evaluation]: ../../packages/align/src/evaluation.ts
[runner]: ../../packages/align/src/runner.ts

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
bun run align --exclude-nonlinear     # linear="no" comparison baseline
```

- **Full run**: every book of a root with the shipped steps. Only this writes:
  one results file per root, `data/align/<root>.results.json`, replaced in one
  move once every book is done. It holds counts per book and no text from the
  books, but it names them, so it is private (root `docs/privacy.md`). Delete it
  freely; the next full run makes it again.
- **Some books** (`-s`, `--exclude-nonlinear`): the same numbers on screen, and
  the results file stays as it was.
- **Compare**: runs both lists on the same words and shows each book that
  changed, in red where VTT coverage falls. It writes nothing.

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
