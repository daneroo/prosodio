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
  - external — private corpora (outside the repo, via config)

## What is in `data/`

One folder per app: `data/<app>/<category>`. It isn't a temp folder: only what
this table lists belongs in it.

- A new folder there gets a row in this table in the same commit.
- What can be rebuilt goes in `data/<app>/cache/`, which can be deleted any
  time.
- Scratch, probes and debug logs go to a temporary folder outside the repo, and
  are removed together with the code that wrote them.

| Folder in `data/`     | Holds                                                                                                                                              | Written by                         | Can it be deleted?                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `align/cache`         | Results of the last full run, one file per root                                                                                                    | Align CLI, and the lab's "Run all" | Yes. A full run makes them again                                                                                                                                 |
| `bookplayer/cache`    | The library index, the locate sweep reports, and the results of `test:e2e:private`                                                                 | Bookplayer                         | Yes. The index is rebuilt at the next start, reports when the sweep runs again. Without the `test:e2e:private` results, the next run has nothing to compare with |
| `epub-validate/cache` | What each parser read from every EPUB, and where they differ                                                                                       | epub-validate                      | Yes. A full run makes it again                                                                                                                                   |
| `transcribe/cache`    | Audio converted to WAV, transcribed segments                                                                                                       | Transcribe                         | Yes. A repeated transcription takes longer                                                                                                                       |
| `transcribe/work`     | Files and logs of each transcription run                                                                                                           | Transcribe                         | Yes, while nothing is being transcribed                                                                                                                          |
| `transcribe/models`   | Whisper models                                                                                                                                     | Downloaded by hand                 | Yes, but [download them](transcribe/model-provenance.md) again before transcribing                                                                               |
| `transcribe/output`   | **The private transcripts** the player, lab and align CLI use. Beside them, `demo/` (made by the demo script) and `benchmarks/` (old measurements) | Transcribe                         | **No.** Every book would have to be transcribed again                                                                                                            |
| `validate`            | **Saved "date added" hints**, in a Git repo of its own that is never pushed                                                                        | Validate CLI                       | **No.** Once an audiobook loses its date, only they still have it                                                                                                |
