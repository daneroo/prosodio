# Tooling

**Goal:** the smallest toolchain that formats, lints and type-checks everything
in the repo, Markdown included. The editor and `bun run ci` give the same
answer, and the setup can be copied to our other Bun repos.

**Status:** we are moving to this from Prettier, ESLint and TypeScript 5.9. Each
box under [How to re-validate](#how-to-re-validate) is ticked when it has been
checked with the new tool.

## Toolchain

`bun run ci` runs these in order. `bun run fmt` fixes the formatting.

- **Format** (`fmt:check`): oxfmt, for code, Markdown, JSON, YAML, CSS and HTML.
  Config: `.oxfmtrc.json`.
- **Lint code** (`lint:js`): oxlint. Config: `.oxlintrc.json`.
- **Lint Markdown** (`lint:md`): markdownlint, for what a formatter can't fix,
  such as a second `#` heading or a code block with no language. oxlint does not
  read Markdown. Config: `.markdownlint-cli2.jsonc`.
- **Types** (`check`): TypeScript 7. Config: `tsconfig.json`.
- **Tests** (`test`): `bun test`.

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

Format:

- [ ] Badly formatted `.md`, `.ts`, `.tsx`, `.json`, `.yaml` and `.css` files
      each fail `fmt:check`, and `fmt` fixes them.
- [ ] A second `fmt` changes nothing.
- [ ] `fmt` leaves `fixtures/audiobooks/`, `.agents/` and generated files alone.

Lint:

- [ ] `lint:md` catches a second `#` heading, a code block with no language and
      a bare URL.
- [ ] `lint:js` catches an unused variable, a React hook inside an `if` and a
      missing effect dependency.

Types:

- [ ] `check` catches a wrong type in a package, in bookplayer and in logo-ui.
- [ ] bookplayer builds, and a book opens and plays.

VS Code:

- [ ] Saving a badly formatted file of each kind above gives what `fmt` gives.
- [ ] The Problems panel shows the same planted mistakes as `bun run ci`.
