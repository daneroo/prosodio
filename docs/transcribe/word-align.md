# Word alignment experiments

## Preliminary conclusion

This experiment tested whether word timestamps or model size would improve
transcript alignment. Each default and word-timestamp pair had identical
transcript coverage and matched-token counts. Moving from `tiny.en` to
`small.en` improved coverage by about 2–3 percentage points across the two
books. The current aligner chooses matches by text. Whether using word timing to
inform those matches would improve alignment remains an open question.

## Full-book runs

The trial uses the full _The Player of Games_ (11h 27m) and _Anathem_ (32h 25m)
audiobooks. For each book and model, align a default cue VTT and a
`--word-timestamps` VTT against the same EPUB. Record transcript coverage,
matched transcript tokens, cue counts, and Whisper runtime. Inspect word
positions against playback to evaluate timestamp accuracy.

Run from the repository root. Use a fresh, uniquely named input link for each
book to give the trial its own cache keys. All six variants for that book can
then share the WAV conversion. Set `audio` to the full audiobook path.

```bash
audio='/path/to/The Player of Games.m4b'
trial=$(mktemp -d "$PWD/data/transcribe/word-align-full.XXXXXX")
input="$trial/The Player of Games-full-${trial##*.}.m4b"
ln -s "$audio" "$input"

for model in tiny.en base.en small.en; do
  bun apps/transcribe/transcribe.ts --input "$input" --model "$model" \
    --threads 6 --cache --output "$trial" --tag "$model.default"
  bun apps/transcribe/transcribe.ts --input "$input" --model "$model" \
    --threads 6 --cache --output "$trial" --tag "$model.word" --word-timestamps
done
```

For each VTT, pass its text and the corresponding EPUB bytes to the shared
`alignBook` function. This lets the comparison use both files directly,
including when the audiobook and EPUB have different basenames. The saved VTTs
live under gitignored `data/transcribe/`.

<!-- full-book trial results begin -->

## Measured results

The bars share a 0–100% transcript coverage scale. Each color ends at the named
model's coverage. One-token cue percentages use nonempty cues and the aligner's
tokenization. Throughput is audio duration divided by Whisper time, which
excludes conversion and alignment.

<!-- markdownlint-disable MD033 -->

<span style="color: #365bf0;">■</span> tiny
<span style="color: #16c5b5;">■</span> base
<span style="color: #f5c331;">■</span> small

<!-- markdownlint-enable MD033 -->

### The Player of Games

<!-- markdownlint-disable MD033 -->

Default cue timing

<div role="img" aria-label="tiny.en 90.81%, base.en 92.61%, small.en 93.78%" style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 90.81%, #16c5b5 90.81% 92.61%, #f5c331 92.61% 93.78%, #aeb6c3 93.78% 100%);"></div>

Word timestamps

<div role="img" aria-label="tiny.en 90.81%, base.en 92.61%, small.en 93.78%" style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 90.81%, #16c5b5 90.81% 92.61%, #f5c331 92.61% 93.78%, #aeb6c3 93.78% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model      | Timing  | Transcript coverage | Matched transcript tokens |    Cues | One-token cues | Whisper time | Throughput |
| ---------- | ------- | ------------------: | ------------------------: | ------: | -------------: | -----------: | ---------: |
| `tiny.en`  | Default |              90.81% |         108,239 / 119,195 |   8,548 |          0.60% |         9:38 |      71.2x |
| `tiny.en`  | Word    |              90.81% |         108,239 / 119,195 | 117,429 |         97.27% |        10:00 |      68.7x |
| `base.en`  | Default |              92.61% |         110,204 / 118,998 |   9,460 |          2.44% |        12:49 |      53.6x |
| `base.en`  | Word    |              92.61% |         110,204 / 118,998 | 117,139 |         97.17% |        13:24 |      51.2x |
| `small.en` | Default |              93.78% |         111,400 / 118,790 |  12,005 |          1.03% |        25:48 |      26.6x |
| `small.en` | Word    |              93.78% |         111,400 / 118,790 | 117,079 |         97.18% |        26:07 |      26.3x |

### Anathem

<!-- markdownlint-disable MD033 -->

Default cue timing

<div role="img" aria-label="tiny.en 91.37%, base.en 92.89%, small.en 93.60%" style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 91.37%, #16c5b5 91.37% 92.89%, #f5c331 92.89% 93.60%, #aeb6c3 93.60% 100%);"></div>

Word timestamps

<div role="img" aria-label="tiny.en 91.37%, base.en 92.89%, small.en 93.60%" style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 91.37%, #16c5b5 91.37% 92.89%, #f5c331 92.89% 93.60%, #aeb6c3 93.60% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model      | Timing  | Transcript coverage | Matched transcript tokens |    Cues | One-token cues | Whisper time | Throughput |
| ---------- | ------- | ------------------: | ------------------------: | ------: | -------------: | -----------: | ---------: |
| `tiny.en`  | Default |              91.37% |         297,558 / 325,654 |  20,409 |          1.12% |        26:41 |      72.9x |
| `tiny.en`  | Word    |              91.37% |         297,558 / 325,654 | 322,849 |         97.74% |        27:35 |      70.5x |
| `base.en`  | Default |              92.89% |         302,497 / 325,663 |  20,033 |          0.07% |        34:28 |      56.4x |
| `base.en`  | Word    |              92.89% |         302,497 / 325,663 | 322,322 |         97.67% |        35:36 |      54.6x |
| `small.en` | Default |              93.60% |         304,971 / 325,837 |  29,610 |          3.88% |      1:07:32 |      28.8x |
| `small.en` | Word    |              93.60% |         304,971 / 325,837 | 321,989 |         97.52% |      1:08:50 |      28.3x |

<!-- full-book trial results end -->
