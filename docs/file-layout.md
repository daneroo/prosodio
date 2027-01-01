# File layout

- Code
  - `packages/` — logic libs
  - `components/` — React UI (kept apart so Tailwind `@source` stays clean)
  - `apps/` — runnables
  - `test/` — tests of the repo itself, such as its tooling
  - `scripts/` — repo-level dev/maintenance scripts (e.g. fixtures fetch +
    sha256 verify + derive)
- Docs
  - `docs/` — durable reference (this set)
    - `agents/` — issue tracker, triage labels, domain-doc rules for the agent
      skills
    - `adr/` — hard-to-reverse decisions (created when the first one is needed)
  - `GLOSSARY.md` — domain glossary at the root (created when the first term is
    resolved)
  - `thoughts/` — `BACKLOG.md` (persistent idea inbox) + transient companion
    files for GitHub issues; see [workflow.md](workflow.md)
    - `plans/<issue#>-<slug>.md` — live checkbox plan
    - `plans/archive/` — closed plans kept while still useful as exemplars;
      removed eventually
    - `design/`, `research/`, `reviews/` — `<issue#>-<slug>.md`
- Data (what may be committed vs kept private: [privacy.md](privacy.md))
  - `fixtures/` — public test data (committed, reproducible — see `scripts/`):
    - `audio/` — small smoke clips + produced `.m4b`
    - `audiobooks/<Author - Title>/` — the `.epub` (committed) beside its large
      `.m4b` (gitignored, refetched)
    - `transcriptions/<Author - Title>.vtt` — committed public VTT fixtures
      paired with books under `audiobooks/`
  - `data/` — gitignored and private; [what is in it](#what-is-in-data)
  - external — the private corpus, outside the repo;
    [what is in it](#what-is-in-reading)

## What is in `data/`

One folder per app, and only what is listed here. It isn't a temp folder:
scratch goes outside the repo.

```text
data/
  align/cache/             last full run of each root
  bookplayer/cache/        library index, locate sweeps, test:e2e:private results
  epub-validate/cache/     what each parser read from every EPUB
  transcribe/cache/        WAVs and transcribed segments
  transcribe/work/         files and logs of each run
  transcribe/models/       Whisper models, downloaded by hand
  transcribe/test-output/  what the tests and the demo write
  validate/                KEEP: saved "date added" hints, in its own Git repo
```

- Only `validate/` can't be made again: never delete it, never push it.
- A new folder gets a line here in the same commit. What can be rebuilt goes in
  `data/<app>/cache/`.

## What is in `Reading/`

The private corpus, outside the repo.

```text
Reading/
  audiobooks/      one book per folder, from nx-audiobook
  transcriptions/  flat <m4b name>.vtt, finished transcripts only, from Transcribe

galois:/Volumes/Space/Reading       staging
  -> syno:/volume1/Reading          production, used by audiobookshelf
  -> davinci:/Volumes/Space/Reading mirror
```

- Sync commands: the `nx-audiobook` README, for now. **Copies must keep mtimes**
  (`rsync -a`, `scp -p`): an audiobook's is its "date added".
- Transcript filenames don't give the model or language, for now.
- Paths: `packages/config/roots.ts`. `AUDIOBOOKS_ROOT` and `VTT_DIR` override
  them in Bookplayer and the align, validate and transcribe CLIs. Export them in
  the shell: `apps/bookplayer/.env` reaches only Bookplayer.
