# Styling

## Colors: one closed list

Every color in Bookplayer and the ebook is one of 13 values, written once, in
`apps/bookplayer/src/styles.css`. Use the name: `bg-page`, `text-quiet`.

| Name               | Role                                                  |
| ------------------ | ----------------------------------------------------- |
| `page`             | page background, dark ebook background, web manifest  |
| `surface`          | bottom bar, cards                                     |
| `raised`           | fields, slider tracks, hover, neutral badges          |
| `content`          | text you came to read, dark ebook text, hovered icons |
| `quiet`            | icons, buttons, secondary text                        |
| `faint`            | times, side notes, disabled controls, placeholders    |
| `primary`          | on, or playing now                                    |
| `error`            | failed                                                |
| `warning`          | needs attention                                       |
| `success`          | fine, connected                                       |
| `paper`            | light ebook background                                |
| `word-highlight`   | active word, word trail                               |
| `search-highlight` | search result                                         |

- **Same color, other role**: point a name at the list (`border`, `focus`,
  `on-primary`, `word-unmatched`, …), so a role can move without a new value.
- **Tints** are a name at the one shared strength, `--tint` (`primary-tint`,
  `error-tint`, …). Never `bg-primary/40`.
- **A new value needs Daniel's yes.** Changing one, or moving a role, doesn't.
- **Disabled** is `disabled:text-faint`; a filled button also gets
  `disabled:bg-raised`.
- **The ebook** gets `--ebook-page` and `--ebook-text` per reading theme, read
  from the stylesheet and injected into its iframe. The Book theme injects
  nothing.
- **Tailwind's own palette is off**: `bg-slate-900` or `bg-white` does nothing.
- The logo keeps its own colors in `@prosodio/logo`; the lab's logo boards show
  them from there, so they hold no raw color either.

`test/colors.test.ts` fails on a raw color in a component (the app's or
`components/`), a value outside the list, two values that look alike, and a web
manifest that differs from `page`.

## The rest

- Tailwind v4 ignores `node_modules`; scan workspace UI with
  `@source "../../../components"`. (Why `components/` is separate from
  `packages/`.)
- `tabular-nums` for time displays (no jitter).
- Subtle `transition-colors`.
