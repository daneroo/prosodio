# Tooling

## Goal

One small toolchain that formats, lints and type-checks everything in the repo,
Markdown included.

VS Code and `bun run ci` must agree. Saving a file gives what `bun run fmt`
gives, and the Problems panel shows what `bun run ci` reports. That depends on
the right extensions and settings, so both are checked in
[VS Code acceptance](#vs-code-acceptance).

The setup should be easy to copy to our other Bun repos.

We are moving to this from Prettier, ESLint and TypeScript 5.9. A box below is
ticked once it has been checked with the new tool.

## Toolchain

`bun run ci` runs these in order. `bun run fmt` fixes the formatting.

- `fmt:check` runs oxfmt on code, Markdown, JSON, YAML, CSS and HTML. Config:
  `.oxfmtrc.json`.
- `lint:js` runs oxlint on code. Config: `.oxlintrc.json`.
- `lint:md` runs markdownlint, for what a formatter can't fix, such as a second
  `#` heading or a code block with no language. oxlint does not read Markdown.
  Config: `.markdownlint-cli2.jsonc`.
- `check` runs TypeScript 7. Config: `tsconfig.json`.
- `test` runs `bun test`.

Style: 80 columns, and Markdown paragraphs are wrapped (`proseWrap: always`).
How we write Markdown: [markdown.md](markdown.md).

## VS Code

Three extensions, recommended in `.vscode/extensions.json`:

- `oxc.oxc-vscode`: oxfmt and oxlint
- `DavidAnson.vscode-markdownlint`: markdownlint
- `TypeScriptTeam.native-preview`: TypeScript 7

They read the same config files as `bun run ci`. Turn off the Prettier and
ESLint extensions for this workspace.

`.vscode/settings.json` names the formatter once per language, `.tsx` included.
A `[language]` block in your own settings beats a general workspace setting, but
not a workspace block for that same language.

## How to re-validate

Do this when a tool is added, replaced or gets a big update. Plant each mistake,
see it caught, then undo it.

### Command line acceptance

- [ ] Badly formatted `.md`, `.ts`, `.tsx`, `.json`, `.yaml` and `.css` files
      each fail `fmt:check`, and `fmt` fixes them.
- [ ] A second `fmt` changes nothing.
- [ ] `fmt` leaves `fixtures/audiobooks/`, `.agents/` and generated files alone.
- [ ] `lint:md` catches a second `#` heading, a code block with no language and
      a bare URL.
- [ ] `lint:js` catches an unused variable, a React hook inside an `if` and a
      missing effect dependency.
- [ ] `check` catches a wrong type in a package, in bookplayer and in logo-ui.
- [ ] bookplayer builds, and a book opens and plays.

### VS Code acceptance

- [ ] `code --list-extensions` lists the three extensions above.
- [ ] Prettier and ESLint are off for this workspace.
- [ ] "TypeScript: Select TypeScript Version" shows the workspace's version 7.
- [ ] Save a badly formatted file of each kind above, then run
      `bun run fmt:check`: it passes with nothing left to fix.
- [ ] The Problems panel shows the same planted mistakes as `bun run ci`.
