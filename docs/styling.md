# Styling

## Colors: one closed list

Every color in Bookplayer and the ebook is one of 12 values, written once, in
`apps/bookplayer/src/styles.css`. Use the name: `bg-page`, `text-quiet`.

| Name               | Role                                                  |
| ------------------ | ----------------------------------------------------- |
| `page`             | page background, dark ebook background, web manifest  |
| `surface`          | top and bottom bars, cards                            |
| `raised`           | fields, slider tracks, hover, neutral badges          |
| `content`          | text you came to read, dark ebook text, hovered icons |
| `quiet`            | titles in bars, icons, buttons, secondary text        |
| `faint`            | bottom bar, cue times, notes, disabled, placeholders  |
| `primary`          | the logo's amber: on, or playing now                  |
| `error`            | failed                                                |
| `warning`          | needs attention                                       |
| `success`          | fine (lab only: the player says it quietly), step 3   |
| `paper`            | light ebook background                                |
| `search-highlight` | search result                                         |

- **Content is bright, everything around it is quiet.** On the player only the
  ebook's text, the active word and a hovered icon are `content`; at home the
  titles are.
- **`primary` means only "on" or "playing now"**: active toggles, sliders,
  timelines, the play button, the active word, the active cue's background (its
  text stays `quiet`), and the ebook chapter on screen in its list. Never focus
  outlines, badges, checkboxes, menu items or one-shot buttons. One exception:
  the link toggle is `faint` while linked and `primary` when unlinked, as the
  way back to what is playing.
- **Same color, other role**: point a name at the list (`border`, `focus`,
  `on-primary`, `gap-note`, `step-1` to `step-4`, the lab's bars, …), so a role
  can move without a new value.
- **Tints** are a name at the one shared strength, `--tint` (`primary-tint`,
  `error-tint`, …). Never `bg-primary/40`. An unmatched word in the transcript
  panel has the `error-tint` background; with steps on, a matched one is
  underlined in its step's color. `word-highlight` (active word, word trail) is
  `primary` at its own strength.
- **A new value needs Daniel's yes.** Changing one, or moving a role, doesn't.
- **Disabled** is `disabled:text-faint`.
- **Scrollbars** are `faint` on a clear track, set once on `html`.
- **The ebook** gets `--ebook-page` and `--ebook-text` per reading theme, read
  from the stylesheet and injected into its iframe. The Book theme injects
  nothing.
- **Tailwind's own palette is off**: `bg-slate-900` or `bg-white` does nothing.
- The logo keeps its own colors in `@prosodio/logo`; the lab's logo boards show
  them from there, so they hold no raw color either.

`test/colors.test.ts` fails on a raw color in a component (the app's or
`components/`), a value outside the list, two values that look alike, too little
contrast, a `primary` that differs from the logo's amber, and a web manifest
that differs from `page`.

## The rest

- Tailwind v4 ignores `node_modules`; scan workspace UI with
  `@source "../../../components"`. (Why `components/` is separate from
  `packages/`.)
- `tabular-nums` for time displays (no jitter).
- Subtle `transition-colors`.
