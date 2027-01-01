# Privacy — public/private data boundary

What may be committed to this public repo, and what must not. Where things live:
[file-layout.md](file-layout.md).

- Committed `fixtures/` — public test data. The location is the contract:
  placing a file under `fixtures/` declares it safe/legal to expose. Large
  binaries are fetched + verified via `fixtures/manifest.jsonc`, not committed.
- `data/` — gitignored, private: caches and other local files
  ([what is in it](file-layout.md#what-is-in-data)).
- The private corpus, audiobooks and transcripts — outside the worktree
  ([what is in it](file-layout.md#what-is-in-reading)).

Rule the reports leak taught: anything derived from private corpora is itself
private — it carries filenames/metadata. No standing committed artifact dir;
promotion to public is deliberate and identity-stripping.

Private regression history: a private artifact dir may be version-tracked as a
NESTED git repo inside its gitignored folder (own `git init`, LOCAL-ONLY, never
pushed) — git history without publication. Exemplar: `data/validate/`. Only for
data that cannot be rebuilt.
