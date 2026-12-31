# Workspace

## Quality gate

- `bun run ci` — the one command: after every edit, before every commit. CI
  (GitHub Actions) runs the same `ci`.
- `bun run fmt` — fixes formatting when `ci` fails.
- `bun run ci:private` — could the player find every word of every private book?
  Takes about half an hour and needs the private books, so it never runs on
  GitHub. Run it after a risky update, or a change to alignment or the reader.
  - A few books: `bun run ci:private -t "part of a name"`. In a window you can
    watch: `WATCH=1 bun run ci:private`.
  - A book fails when it got worse than in the last accepted run. A full run
    where nothing fails is accepted by itself. To accept one with failures, run
    `bun run ci:private:accept`.

## Tests

- Beside the code they test, or in the `test/` folder of the app or of the repo.
- A plain `bun test` skips the slow ones. An environment variable turns them on:
  `RUN_E2E_TESTS` (`bun run test:e2e`) and `RUN_PRIVATE_TESTS`
  (`bun run ci:private`).

## Testing gotchas

- React components: RTL needs a DOM, bun has none. Register `happy-dom` per-file
  via dynamic import so it loads before RTL:

  ```ts
  GlobalRegistrator.register();
  const { render } = await import("@testing-library/react");
  ```

- Apps with their own build are excluded from root `tsc` and run their own
  `check` (Astro -> `astro check`; a Vite/React app needs DOM libs + its own
  tsconfig).

## Root `check` target

Root `check` is `tsc --noEmit && bun run --filter '@prosodio/*' check`, not a
plain `tsc`:

- The first `tsc` types every package/app that CAN compile under the root
  tsconfig; excluded apps (see above) type themselves via their own `check`
  script.
- The `--filter` half discovers member `check` scripts generically — it skips
  members without one and propagates any failure — so a future divergent app
  adds its own `check` without editing the root command (never hardcode
  `tsc -p apps/<name>` at root; that does not scale). Exemplar:
  `apps/bookplayer` (a TanStack/Vite app;
  [decision record](https://github.com/daneroo/prosodio/blob/c57c97b7a92d9f8c0e425447f650e6d99796f974/thoughts/plans/archive/bookplayer.md),
  in git history).

Gotchas an excluded app introduces:

- Root tsconfig `"exclude"` REPLACES the default list, so restate
  `"node_modules"` alongside the excluded app.
- An app pinning `@types/node` can stop it hoisting to the root — keep
  `@types/node` as a root dev dep so the other members still resolve bun/node
  types.

## Seeding this repository

The validated recipe — follow it instead of re-planning. Configs are generated
(`bun init`, `bun add`), then edited; never hand-write versions.

- `git init` first, then `LICENSE` + `README` + `AGENTS.md` + thin `CLAUDE.md`.
- `bun init -y` (non-destructive: keeps README/CLAUDE, merges package.json).
  Delete its `.cursor/` and `index.ts`; drop the dead `"module"` field.
- Workspaces `packages/* components/* apps/*`; empty `catalogs.runtime`.
- `bun add -d oxfmt oxlint oxlint-tsgolint markdownlint-cli2`.
- `.vscode/`, and the tool configs: [tooling.md](tooling.md).
- `smoke-remove-me.test.ts` so `ci` passes on the empty workspace; delete when
  real tests arrive.
