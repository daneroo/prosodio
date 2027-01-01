# Locate sweep

What the bookplayer "locate sweep" verifies, and what an `ok` means. It is a
sanity check on the **DOM-path → epubcfi** path — the join between a matched
token's server-captured EPUB address and a working epub.js locator in the
browser. Dev-only, and not in `bun run ci`: it needs a browser and a served
book. `bun run test:e2e` runs it over the fixtures, `bun run test:e2e:private`
over every private book ([workspace.md](../workspace.md#tests)).

Code: `apps/bookplayer/src/lib/locate-sweep.ts` (`sweepBook`). Pages:
`/lab/locate/:bookId` (one book), `/lab/locate` (whole corpus). The pages are
quick and remember earlier results; the private e2e test is slow and trusts
nothing from before.

## Why, and the other two checks

The server records each EPUB word's place as a DOM path in its own parse (jsdom)
of the section. The browser parses the same bytes again, and the path only holds
if both trees are the same. That can't be proven, so there are three checks:

- **L1, capture** (unit test, Alice): the paths resolve in a fresh jsdom parse,
  and give the same words. It proves the capture and the resolver, not that the
  browser's tree is the same.
- **L2, section parity** (`checkSectionParity`, in the player): before any word
  of a section is located, all its paths and text lengths are compared with the
  browser's tree. One that differs marks the whole section unlocatable.
- **L3, this sweep**: word by word, through the real epub.js.

An epubcfi is only ever made in the browser. One made on the server would test
another tree than the one shown.

## Scope

- Runs entirely client-side, in the same browser code path the reader uses —
  epub.js is dynamic-imported into the page and parses each section with the
  browser's own DOMParser (mime by file extension). It is the real runtime, not
  a simulation.
- Does NOT render the book to screen — no `rendition.display`. It stops at
  proving the cfi is generatable and round-trippable; visual navigation/paint is
  the player's job, not the sweep's.
- Sweeps every EPUB token, or only the matched ones: those paired with a word of
  the transcript (`artifact.match.spans`). The lab pages let you choose. The e2e
  tests sweep every token once, and count the matched ones along the way.

## What one `ok` means

For each EPUB token, against the epub.js-parsed section document, all of:

1. path — the captured DOM locator (`segPaths` + seg/offset columns) resolves to
   a `Range` (`diagnoseRangeFromDomPath`).
2. text — `normalize(range.toString())` equals
   `normalize(tokenRaw(vtt, vttSeq))`, the ALIGNED narration word (via the
   span's vtt↔epub mapping). This confirms the located range holds the matched
   content, not just any text. An unmatched token has no narration word, so it
   skips this step.
3. cfi — `section.cfiFromRange(range)` produces an epubcfi.
4. roundtrip — `new EpubCFI(cfi).toRange(document)` returns a range whose text
   equals step 2's. This confirms the cfi is valid and self-consistent.

Any step failing → the token is counted `failed` with that step recorded (first
20 per section kept for triage). Section-level parity (L2) is recorded alongside
but does not gate the per-token loop — the sweep MEASURES, it does not
short-circuit.

## Report

`SweepReport`:
`{ bookId, totals { sections, tokens, ok, failed }, sections[] }`. Each section
carries `parseMode`, `extensionPredictedMode` (a mismatch predicts parity risk),
parity result, and capped `failures`. Persisted as
`data/bookplayer/cache/<bookId>.locate-sweep.json` via
`PUT /api/locate-sweep/:bookId`; `/lab/locate` reads the index
(`GET /api/locate-sweep`) and re-runs on demand.

## Interpreting results

- clean = `failed 0`; zero-ok = `ok 0 && tokens > 0` (locators structurally
  broken for the whole book); partial = some failed.
- A `path` failure with `parseMode` ≠ `extensionPredictedMode` is the
  parser-mode mismatch class (fixed 2026-07-10, extension-driven parsing).
- A `path` failure where both are equal is a deeper parity divergence (e.g.
  document-prolog differences on Calibre `.html`). Seen 2026-07 in two
  Calibre-converted books and resolved by replacing them; the corpus then swept
  clean. A `documentElement`-anchoring fix stays optional: revisit only if a new
  case appears.
