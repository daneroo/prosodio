# Align

Sparse VTT–EPUB alignment: high-confidence anchors connecting a Whisper
transcript's word positions and times to EPUB text positions. An ordered list of
matching steps (`steps` in
[`packages/align/src/config.ts`](../../packages/align/src/config.ts)): each one
matches phrases that occur once on both sides, the first in the whole book, the
others inside the gaps left, without touching an earlier match. Design:
[`thoughts/design/epoch4-alignment-design.md`](../../thoughts/design/epoch4-alignment-design.md).

This app is the CLI (`@prosodio/align-cli`): listing books, report writing, and
the manual-review workflow. The engine lives in
[`packages/align`](../../packages/align) (`@prosodio/align`), shared with
`apps/bookplayer` (extraction decision record:
[`thoughts/plans/archive/bookplayer-align.md`](../../thoughts/plans/archive/bookplayer-align.md);
the app-dir rename is deferred debt, BACKLOG `align-cli-rename`).

## TODO

- Corpus-evidence decisions pending the first full private run: `linear="no"`
  default, coverage baseline, review sample size.

## Operations

```bash
bun run align                      # align every book in every root
bun run align -- --list            # list only: books, and why others can't be
bun run align -- -r fixtures       # one root (fixtures | private | all)
bun run align -- -s "culture banks"   # filter books (AND, case-insensitive)
bun run align -- --exclude-nonlinear  # linear="no" comparison baseline
```

Quality gate: root `bun run ci` (from the repo root) — no app-local check
scripts.

Reports land in `reports/` — gitignored, PRIVATE (derived from the private
corpus; see root `docs/privacy.md`), with a nested LOCAL-ONLY git repo for
regression history. An unfiltered all-roots run regenerates the whole tree
(preserving `.git`); filtered runs upsert. Per book:
`reports/<root>/<base>.alignment.json`, with a record per matching step (its
spans, the words it gained, the VTT coverage after it); per run:
`reports/summary.json`.

## Manual anchor review

Each book report carries `reviewSamples` — a deterministic stratified sample
(edge-first, edge-last, interior, anomaly-adjacent) with the narration text, the
book text, and the narration timestamp. Procedure:

1. Read `vttText` vs `epubText`; play the audio at `vttStartSec` when in doubt.
2. An anchor fails only if the narration at that time is NOT the book text at
   that address. Record failures with a reason code:
   - `false-anchor` — texts genuinely differ (algorithm error; blocking)
   - `repeated-phrase` — anchor landed on the wrong occurrence
   - `transcript-error` — Whisper misheard; texts agree with the audio intent
   - `edition-diff` — narration and EPUB are different editions
3. Zero-match spine items and anomalous gaps (in `metrics.warnings` and
   `metrics.anomalies`) get a reason each: front-matter, images, edition gap, or
   algorithm failure.

No `false-anchor` is allowed among the spans of step 1.

## Setup

`bun install` from the repo root. The roots come from
[`packages/config`](../../packages/config), as in the bookplayer; other paths
live in [`lib/config.ts`](lib/config.ts). Missing roots are skipped with a
warning. Algorithm parameters live with the engine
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
