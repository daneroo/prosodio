# docs

For dev and LLM alike: brevity, accuracy, nothing extra. One fact, one home.
Flat files in three groups; this index is the taxonomy (BACKLOG `docs-taxonomy`
tracks the pending pipeline docs).

## Working here

How to work in this repo — layout, workflow, tooling, style.

- [file-layout.md](file-layout.md) — where things live
- [privacy.md](privacy.md) — public/private data boundary
- [workflow.md](workflow.md) — idea -> grill -> spec -> tickets flow; backlog
  inbox, working files
- [agents/](agents/) — agent-skill config: issue tracker, triage labels,
  domain-doc rules
- [adr/](adr/) — hard-to-reverse decisions; terms live in the root
  [GLOSSARY.md](../GLOSSARY.md)
- [workspace.md](workspace.md) — quality gate, testing gotchas, seeding
- [dependency.md](dependency.md) — adding, workspace imports, catalogs, updates
- [tooling.md](tooling.md) — formatting, linting, types and VS Code
- [markdown.md](markdown.md) — markdown authoring style
- [coding-style.md](coding-style.md) — top-down + reconciliation conventions
- [styling.md](styling.md) — theming + Tailwind

## Pipeline & data

What the system does and what must hold about the data — algorithms, contracts,
invariants. Grows by harvesting settled `thoughts/design/` docs.

- [corpora/](corpora/) — corpus contracts (index:
  [corpora/README.md](corpora/README.md))
  - [corpora/metadata.md](corpora/metadata.md) — where title/author/series/
    narrator come from (m4b tags are canonical; basename is a flagged fallback)
  - [corpora/validation.md](corpora/validation.md) — corpus validation: one
    core, CLI + web skins, three corpora; milestones to nx-audiobook parity
- [align/alignment.md](align/alignment.md) — how transcript words are matched to
  ebook words, what each matching step is worth, what may come next
- [caching.md](caching.md) — caching principles (keyed, versioned,
  always-revalidated, managed), and why alignments have no cache on disk

## Frameworks

- [framework-tanstack.md](framework-tanstack.md) — TanStack Start bootstrap +
  media-serving pattern (validated in apps/bookplayer)
- [framework-astro.md](framework-astro.md) — Astro/Starlight bootstrap
  (unvalidated)

## Applications

- [bookplayer/](bookplayer/) — Bookplayer architecture and operating contracts
- [bookplayer/locate-sweep.md](bookplayer/locate-sweep.md) — what the locate
  sweep verifies; what an `ok` means
- [bookplayer/reader-iframe.md](bookplayer/reader-iframe.md) — reader iframe
  event gating (WebKit 218086) and the EPUB script posture
- [transcribe/](transcribe/) — multilingual transcription and performance
- [../packages/logo/README.md](../packages/logo/README.md) — the Prosodio logo:
  meaning, sizes, visual rules
