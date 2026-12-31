# Tooling

## Goal

One small toolchain that formats, lints and type-checks everything in the repo,
Markdown included.

`bun run ci` decides. VS Code follows it: it reads the same config files, shows
no errors that `ci` doesn't, and saving a file gives what `bun run fmt` gives.

The setup should be easy to copy to our other Bun repos.

It replaced Prettier, ESLint and TypeScript 5.9 on 2026-12-31. A box below is
ticked once it has been checked with the new tools.

## Toolchain

`bun run ci` runs these in order. `bun run fmt` fixes the formatting.

- `fmt:check` runs oxfmt on code, Markdown, JSON, YAML, CSS and HTML. Config:
  `.oxfmtrc.json`.
- `lint:js` runs oxlint on code. It uses the types, through `oxlint-tsgolint`.
  Config: `.oxlintrc.json`.
- `lint:md` runs markdownlint, for what a formatter can't fix, such as a second
  `#` heading or a code block with no language. oxlint does not read Markdown.
  Config: `.markdownlint-cli2.jsonc`.
- `check` runs TypeScript 7. Config: `tsconfig.json`.
- `test` runs `bun test`.

Style: 80 columns, sorted imports, and Markdown paragraphs are wrapped
(`proseWrap: always`). How we write Markdown: [markdown.md](markdown.md).

## VS Code

Three extensions, recommended in `.vscode/extensions.json`:

- `oxc.oxc-vscode`: oxfmt and oxlint
- `DavidAnson.vscode-markdownlint`: markdownlint
- `TypeScriptTeam.native-preview`: TypeScript 7

Each must be installed and enabled. To enable one for this repo only, find it
with `@disabled` in the Extensions panel and choose "Enable (Workspace)". When
VS Code asks to use the workspace's TypeScript version, choose "Allow".

They read the same config files as `bun run ci`. The Prettier and ESLint
extensions have nothing to do here.

`.vscode/settings.json` names oxfmt as the formatter for everything. It repeats
that for three file types, only because Daniel's global settings name another
formatter for them, and a global rule for one file type beats a general rule in
the repo.

## How to re-validate

### In `bun run ci`

[scripts/tooling.test.ts](../scripts/tooling.test.ts) feeds each tool files that
are wrong on purpose, and checks that it catches or fixes them. It is part of
`bun run ci`, so it runs before every commit.

- [x] oxfmt fixes `.md`, `.ts`, `.tsx`, `.json`, `.yaml` and `.css`, and a
      second run changes nothing.
- [x] oxfmt sorts imports, but never moves one with no name, or the comment that
      opens a file. That comment needs a blank line after it.
- [x] oxfmt leaves `fixtures/audiobooks/`, `.agents/` and `routeTree.gen.ts`
      alone.
- [x] markdownlint catches a second `#` heading, a code block with no language
      and a bare URL.
- [x] oxlint catches an unused variable, a React hook inside an `if`, a missing
      effect dependency and a forgotten `await`.
- [x] Vendored skills are not linted, as code or as Markdown.

Not in that test, so checked by hand when TypeScript or bookplayer's build tools
change:

- [x] `bun run check` catches a wrong type in a package, in bookplayer, in
      epub-validate and in logo-ui.
- [x] bookplayer builds, and `apps/bookplayer/scripts/burn-in.ts` opens and
      plays every fixture book, on the dev server and in the built app.

### By hand, in VS Code

After a tool or an extension changes. Ask an agent to walk you through it. The
agent makes the files, checks each result and removes the files; you only open
and save.

- [x] Save a badly formatted `.md` and a badly formatted `.tsx` file: each ends
      up as `bun run fmt` would leave it.
- [x] Open a file with a wrong type and an unused variable: VS Code shows the
      same errors as `bun run ci`, and none in a good file.
