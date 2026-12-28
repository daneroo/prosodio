# @prosodio/bookplayer

Local-first web app: browse the audiobook library, read the EPUB while
listening, follow the VTT transcript, and inspect the narration<->book alignment
(word-level match runs via `@prosodio/align`, with the ebook linked to the
audio). Design and decision records, kept in git history:
[bookplayer.md](https://github.com/daneroo/prosodio/blob/c57c97b7a92d9f8c0e425447f650e6d99796f974/thoughts/plans/archive/bookplayer.md)
and
[bookplayer-align.md](https://github.com/daneroo/prosodio/blob/210d7e6952698b33c1116dee9c0c85c15d6e4c59/thoughts/plans/archive/bookplayer-align.md).

## TODO

- Surface scan warnings beyond a count (v1 shows count; details in server logs)
- Fold `src/lib/config.ts` into `packages/config` when `promote-app-config`
  lands
- Metadata policy changes do not invalidate the cache (fingerprint-gated reuse);
  delete `data/bookplayer/cache/` to force re-enrichment

## Operations

- `bun run dev` — dev server on port 3000, reachable on all LAN interfaces
  (`--host`; e.g. `http://galois:3000` via MagicDNS) (run from this directory)
- iPad over HTTPS (stopgap until production exists): the screen wake lock needs
  a secure context
  ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API))
  and `http://galois:3000` is not one
  - enable HTTPS certificates on the tailnet (admin console → DNS → HTTPS
    Certificates; [Tailscale](https://tailscale.com/kb/1153/enabling-https)),
    run `tailscale serve 3000` alongside `bun run dev` (on macOS the CLI is
    `/Applications/Tailscale.app/Contents/MacOS/Tailscale`)
    ([Tailscale](https://tailscale.com/kb/1312/serve)), open
    `https://galois.<tailnet>.ts.net` on the iPad (Add to Home Screen from
    there)
  - each origin has its own browser storage: positions, settings and the
    audiobookshelf API key start empty
- `bun run build` then `bun run start` — production build + serve
- `bun run scripts/burn-in --help` — private-corpus browser and RSS probe
- Quality gates are root-level: `bun run ci` from the repo root
- Volatile state: `data/bookplayer/{cache,evidence}` (gitignored); `cache/`
  holds the metadata index (`index.json`) and the locate sweep reports. No
  alignment is written to disk.

## Setup

- `cp .env.example .env`; `BOOKPLAYER_ROOT=fixtures|private` selects the active
  library root (default `fixtures`; exactly one root per run). Private-root dirs
  can be overridden with `AUDIOBOOKS_ROOT` / `VTT_DIR`.
- The fixtures flow needs `bun scripts/fetch-and-check-fixtures.ts` (repo root)
  once, to fetch the gitignored Alice m4b.

## Context

- TanStack Start + React + Tailwind on Nitro (bun preset), scaffolded with
  `@tanstack/cli`.
- Asset endpoints (`/api/{audio,cover,epub,vtt}/$bookId`) are nitro handlers
  (`server/handlers/`), not TanStack server routes: nitro's dev middleware only
  dispatches media-element requests (`Sec-Fetch-Dest` image/audio) to routes in
  its own routing table.
- Canonical record: one `.m4b` + `cover.jpg|png` per directory; `.epub` and a
  basename-matched `.vtt` (from the transcriptions dir) are capabilities. Of
  several EPUBs, the one named like the audiobook wins, else the first by name.
- Progress (audio position, EPUB CFI, filters) lives in `localStorage`.
- Player addresses: `/player/:bookId` plays the book from the saved audio
  position; `?follow=audiobookshelf` is follow mode; `?at=<seconds>` is a visit
  (what it shows and leaves alone: `src/lib/player-visit.ts`). A missing,
  malformed, negative or too late time opens the book normally, and follow mode
  ignores it. Link to a visit with `playerVisit(bookId, sec, audioSec)`, which
  gives the props of a `Link` or `navigate`, or null where the player would open
  the book normally instead.
- `GET /api/alignment/:bookId` (`server/handlers/alignment.ts`) serves the
  versioned `AlignmentArtifact` (`@prosodio/align`) to the player and Locate:
  `If-None-Match` -> 304, gzipped when `Accept-Encoding` allows,
  `Cache-Control: no-cache`. `GET /api/lab/alignment/:bookId` serves the lab's
  book page. What is remembered and what is computed:
  [caching.md](../../docs/caching.md). The client derives everything else
  (`@prosodio/align/browser`: token times, epubSeq, steps, cue aggregates,
  locator lookup) — no server-side join.
- Dev-only `/lab/alignment` shows the last full run over every book
  (`GET /api/lab/alignment-results`), the same results file the align CLI
  writes. "Run all" starts a new one (`/api/lab/alignment-run`: `POST` starts,
  `GET` tells how far it is). It runs in worker processes of the server, so it
  goes on when the page is closed and stops when the server does. Only a run
  that completes replaces the results.
- Dev-only `/lab/alignment/:bookId` counts one book with the full run's own code
  (`@prosodio/align/evaluation`), so on the same files and steps its numbers are
  the book's row on the list. Each place links to a visit at a matched word
  (`placeVisitTime` in `src/components/lab/places.ts`), because the ebook only
  moves to one: a gap opens on the last matched word before it. Without a time
  before the end of the audio, or while its length isn't known, there is a note
  instead of the link.
- Dev-only `/lab/alignment/sample` shows the active root's draws, one match at a
  time, with all verdicts (`src/server/judged-sample.ts`). It only reads the
  draws' files, again every few seconds while it is looked at, so new verdicts
  show up by themselves; a file it can't use is named and left out. The draw,
  the match and the filters are in the address.
- EPUB locate (`EpubReader.tsx`) validates whole-section parity
  (`checkSectionParity`, `@prosodio/align/browser`) once per section href before
  trusting any token locate in it; a parity failure warns once per section (not
  once per token) and the section is marked unlocatable.
- Extraction parse mode is extension-driven, mirroring epub.js
  (`parserPreferenceForHref`, `packages/align/src/epub-extract.ts`):
  `.xhtml`/`.xht` -> XML-first; `.html`/`.htm` -> straight HTML parse, even when
  the content is well-formed XHTML (matching the browser matters more than
  parser purity). `ParseMode` = `xhtml | html | html-fallback` — `html-fallback`
  is malformed content forced through the lenient HTML parser:
  predicted-unlocatable, since epub.js hits the same malformed markup and gets a
  parsererror tree.
- Dev-only `/lab/locate/:bookId` (`src/routes/lab.locate.$bookId.tsx`) sweeps
  every matched EPUB token through the real epub.js: DOM path resolve -> text
  guard -> `cfiFromRange` -> `EpubCFI` round-trip. Reports totals + per-section
  detail (incl. `parseMode` vs extension-predicted mode) in the UI and via
  `window.__locateSweepReport`; auto-persists its report on completion; never
  runs outside `import.meta.env.DEV`. In the player, "Inspect Book (lab)" in the
  settings panel opens it.
- `/lab/locate` (`src/routes/lab.locate.index.tsx`) runs the same sweep across
  every book with both EPUB and transcript, sequentially one book at a time;
  "Run all"/"Run missing" plus a per-row "Run", live per-book progress, and a
  totals footer (clean/partial/zero-ok, token sums). Sweep reports persist
  server-side via `GET/PUT /api/locate-sweep/:bookId`
  (`server/handlers/locate-sweep.ts`, `src/lib/locate-sweep-store.ts`) as
  `data/bookplayer/cache/<bookId>.locate-sweep.json`; `GET /api/locate-sweep`
  returns the totals-only index for the corpus table.
