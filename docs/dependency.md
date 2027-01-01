# Dependencies

## Adding

- Shared dev dep: `bun add -d <pkg>` at root.
- Member dep: `cd <member>` then `bun add <pkg>`.
- The tools behind `bun run ci` are root dev deps with an exact version, so that
  every machine formats and checks the same way ([tooling.md](tooling.md)).

## Workspace imports

Reference another member by name with the `workspace:*` protocol:

```json
{ "dependencies": { "@scope/x": "workspace:*" } }
```

`bun add @scope/x` resolves npm first, so add that line by hand, then
`bun install` from root.

## Catalogs

`catalogs.runtime` pins one version of a dep used by 2+ members in a single
place, so the duplicated sub-dependency can't drift. Add an entry only when
shared; members then reference `"catalog:runtime"`.

## Updates

Update one group at a time, one commit per group. Stop the dev server first.

1. `bun run outdated` — look, and pick a group: packages that are checked the
   same way, such as the linters.
2. Read the release notes of every version in between, and see who published it.
3. `bun run outdated:fix` — tick only that group. Or name the packages:
   `bun update -r <pkg> <pkg>`.
4. For a package in the catalog, also set its new version by hand in the root
   `package.json`. Bun installs the new version but leaves that line as it was.
5. Install from scratch. Bun trusts `bun.lock` and does not notice an old copy
   left in a `node_modules`:

   ```sh
   rm -rf node_modules {apps,packages,components}/*/node_modules
   bun install
   ```

6. `bun run ci` and `bun run test:e2e`, and try what the group affects.
7. `bun run test:e2e:private`, when the group can change how books are read,
   aligned or shown: the EPUB libraries, jsdom, Vite, TanStack, Nitro, React,
   Playwright. Compare the books that fail with the run before.

Packages that move together: `react` with `react-dom`; `oxlint` with
`oxlint-tsgolint`.

When copying an app in from another repo, leave its `node_modules` behind.
