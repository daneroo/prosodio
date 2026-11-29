# AGENTS.md

Canonical instructions for agents and humans. `CLAUDE.md` points here.

prosodio is a Bun monorepo for managing, aligning, and playing audiobooks
alongside their ebooks on a synchronized timeline.

## Quality

- `bun run ci` — after every edit, before every commit
- `bun run fmt` — fix formatting when `ci` fails

## Execution

For a spec's tickets, see the Coordination and Delegation sections of
[docs/workflow.md](docs/workflow.md): each ticket gets a `Tier:` line, and a
coordinator runs them one at a time.

## Layout

- Code
  - `packages/` — logic libs
  - `components/` — React UI
  - `apps/` — runnables
- Docs
  - `docs/` — durable reference (index: [docs/README.md](docs/README.md))
  - `thoughts/` — idea inbox (`BACKLOG.md`) + companion files for GitHub issues
    (plans, designs, research, reviews)
- Data
  - `fixtures/` — public test data (committed)
  - `data/` — gitignored, volatile (outputs, scratch)
  - external — private corpora (outside the repo, via config)

## Agent skills

### Issue tracker

GitHub Issues on `daneroo/prosodio`, via the `gh` CLI. See
`docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label string equal to its role name. See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`, created lazily. See
`docs/agents/domain.md`.
