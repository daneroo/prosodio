# Workflow

Idea -> grill -> spec -> tickets -> implement -> done.

- Idea: a line in `thoughts/BACKLOG.md`.
- Grill: `/grill-with-docs` sharpens the idea by interview; terms land in
  `GLOSSARY.md`, hard-to-reverse decisions in `docs/adr/`.
- Spec: `/to-spec` publishes the grilled idea as a parent issue on GitHub
  (`daneroo/prosodio`).
- Tickets: `/to-tickets` splits the spec into child issues (sub-issues with
  blocked-by edges). "Ticket" always means a GitHub child issue.
- Implement: `/implement` works one ticket; `/t3-implement-spec` runs a whole
  spec, ticket by ticket.

A GitHub issue is a spec or a ticket, nothing else. Anything not yet grilled is
a backlog line.

Tracker conventions: `docs/agents/issue-tracker.md` (written by
`/setup-matt-pocock-skills`). Everything in `thoughts/` is transient except
`BACKLOG.md`.

Filenames in both `docs/` and `thoughts/` are lowercase kebab; only `README.md`,
`BACKLOG.md` and `GLOSSARY.md` are capitalized, as recognized repository
indexes. (`docs/` was UPPERCASE until 2026-07-12 — reversed as a mistake; if you
find a reference to the old casing elsewhere, fix it.)

Prosodio's one required quality gate is `bun run ci` (see `AGENTS.md`). This
convention is shared with other repos using the same docs/thoughts model (e.g.
nix-hardy uses `just pre-commit`) — the invariant is "name one gate," not a
specific command.

## Backlog — `thoughts/BACKLOG.md`

An idea inbox: snippets worth not forgetting, not yet worth an issue. Grouped by
theme (`## player-ux`, `## corpus quality`, …); themes are the only structure.

```md
- [ ] <id> — <imperative title>; <a few lines max>
```

- `<id>`: lowercase kebab slug, unique within the file.
- Promotion: grill it, publish the spec, then delete the line. The spec is the
  record; git keeps the rest.
- No scheduling and no closed history here — both live in GitHub.

## Working files — `thoughts/<kind>/<issue#>-<slug>.md`

Companion files for an issue, linked from its body. Kinds: `plans/` (live
checkboxes), `design/`, `research/` (where `/research` writes), `reviews/`. The
slug is short, for easy browsing: `thoughts/plans/42-player-sync.md`.

Short-lived: once the issue closes, delete the file, or move a plan to
`plans/archive/` while it is still useful as an exemplar. Prune archives once
nothing depends on them.

A plan file, when an issue warrants one:

```md
# #<issue> — <title>

Goal: <one line>.

- [ ] step
- [ ] step
```

Steps are checkboxes — the agent's live progress tracker; tick as you go.

## Coordination

A spec's tickets run one at a time on the spec's branch, one commit each, with
`bun run ci` green before every commit. In T3 Code, use
[`/t3-implement-spec`](../.agents/skills/t3-implement-spec/SKILL.md) instead of
`/implement-spec`: the coordinator runs one implementer thread per ticket.

- The implementer commits its ticket, pushes the spec branch and ticks the
  acceptance criteria it verified, with evidence in a comment.
- The coordinator reviews the commit against the ticket, settles the thread and
  starts the next ticket. It does not wait for Daniel unless something is
  unclear or departs from the spec.
- Criteria only Daniel can judge stay unticked. They don't hold up later tickets
  unless the ticket says so; the coordinator collects them before the PR.
- Tickets stay open until the spec's PR closes them.

The coordinator may ask a model from a different provider for an independent
review, of one ticket or of the whole spec's work before the PR.

Before the first ticket, the coordinator proposes a model and effort for each
tier and for reviews, picked from what the harness offers, as a ready default
Daniel can accept with a yes.

## Delegation

When `/to-tickets` breaks work down, each ticket gets a `Tier:` line: a model
class and an effort level, plus boundaries, risk and verification where not
obvious. Classes are provider-neutral; the coordinator maps them to the models
the harness offers.

- `low`: small, fast model. Mechanical work: renames, extractions with no
  behaviour change.
- `med`: mid model. Scoped feature or refactor work with a written ticket.
- `coordinator`: the top-level agent. Specs, review, acceptance, the PR. It may
  raise a ticket's tier when the work turns out harder.

## Design — `thoughts/design/<issue#>-<slug>.md`

Working system design: problem, constraints, alternatives, decisions, and open
questions. Designs explain what should be built and why; specs and tickets turn
the chosen design into executable work.

- A design may span several tickets, but should still have one clear topic.
- Superseded design drafts are consolidated rather than accumulated; Git keeps
  their history.
- When implementation settles the design, harvest what is still useful — terms
  into `GLOSSARY.md`, hard-to-reverse decisions into `docs/adr/`, operational
  facts into code, tests, or durable `docs/` — then delete the transient design.
