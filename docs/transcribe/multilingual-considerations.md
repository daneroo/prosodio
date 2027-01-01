# Multilingual transcription

## Preliminary conclusion

On the Italian audiobook, selecting multilingual weights with Italian specified
made the biggest difference. At the same model size, transcript coverage rose
from 7.75% with `small.en` to 95.20% with multilingual `small`. Model size also
mattered among the Italian runs. Coverage rose from 74.67% with `tiny` to 89.03%
with `base` and 95.20% with `small`.

On both French audiobooks, selecting a multilingual model and specifying French
made the biggest difference. Every English-only run stayed below 4% transcript
coverage. With French specified, coverage rose with each model size, from about
54–58% with `tiny` to about 70% with `base` and 79–83% with `small`. The gain
from `base` to `small` was 9–13 percentage points across the two books. Coverage
was lower than in the Italian trial at every multilingual model size. That gap
may reflect differences between the books.

## One-off transcription

The English `tiny.en` default serves most of the roughly 1,000 audiobooks in the
library. The batch queue uses that default. Book records are language-agnostic,
and the operator sets the language on the command line for an occasional
exception.

The one-off Italian command uses the multilingual Whisper `tiny` weights.
[Model provenance and download](model-provenance.md)

Run the one-off command from the repository root with `ffmpeg`, `ffprobe`, and
`whisper-cli` on `PATH`.

```bash
bun apps/transcribe/transcribe.ts \
  --input '/path/to/Italian audiobook.m4b' \
  --model tiny --language it --no-cache
```

The command writes the usual VTT with provenance headers to the corpus's
transcriptions folder; if the audiobook already has a transcript, it asks for
`--overwrite`. In both the book and segment headers, `model: "tiny"` identifies
a multilingual run, and `model: "tiny.en"` identifies an English-only run. The
run's `runconfig.json` records the exact language override.

To compare against `tiny.en`, copy the baseline VTT out of the transcriptions
folder before replacing it, then compare both runs against the same EPUB.
[Align CLI](../../apps/align/README.md)

## Local Italian trial

All six runs used the same full audiobook, about 4 hours 6 minutes, with
ordinary cue timing. The multilingual runs explicitly selected Italian.
Transcript coverage counts matched transcript tokens. Whisper time excludes
audio conversion and alignment.

Both bars span 0–100% coverage. The end of each color marks that model's
coverage.

<!-- markdownlint-disable MD033 -->

<span style="color: #365bf0;">■</span> Tiny
<span style="color: #16c5b5;">■</span> Base
<span style="color: #f5c331;">■</span> Small

English-only models

<div role="img" aria-label="English-only models on a 0–100% scale. tiny.en 0.22%, base.en 0.25%, small.en 7.75%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 0.22%, #16c5b5 0.22% 0.25%, #f5c331 0.25% 7.75%, #aeb6c3 7.75% 100%);"></div>

Multilingual models with Italian selected

<div role="img" aria-label="Multilingual models with Italian selected on a 0–100% scale. tiny 74.67%, base 89.03%, small 95.20%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 74.67%, #16c5b5 74.67% 89.03%, #f5c331 89.03% 95.20%, #aeb6c3 95.20% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model      | Language setting | Transcript coverage | Matched transcript tokens | Whisper time |
| ---------- | ---------------- | ------------------: | ------------------------: | -----------: |
| `tiny.en`  | English only     |               0.22% |               34 / 15,695 |         5:05 |
| `tiny`     | Italian          |              74.67% |           18,122 / 24,268 |         3:06 |
| `base.en`  | English only     |               0.25% |               79 / 31,115 |         7:23 |
| `base`     | Italian          |              89.03% |           21,508 / 24,157 |         3:56 |
| `small.en` | English only     |               7.75% |            1,856 / 23,936 |         9:01 |
| `small`    | Italian          |              95.20% |           22,851 / 24,003 |         7:47 |

## Local French trial

The six variants for each book use ordinary cue timing and Align CLI with the
same EPUB. The multilingual runs explicitly select French. Whisper time excludes
audio conversion and alignment.

### Candide

All six runs used the full audiobook, about 3 hours 53 minutes. With French
selected, `base` gained 13.00 percentage points relative to `tiny`, and `small`
gained 12.60 percentage points relative to `base`.

Both bars span 0–100% coverage. The end of each color marks that model's
coverage.

<!-- markdownlint-disable MD033 -->

<span style="color: #365bf0;">■</span> Tiny
<span style="color: #16c5b5;">■</span> Base
<span style="color: #f5c331;">■</span> Small

English-only models

<div role="img" aria-label="0–100% transcript coverage. tiny.en 0.00%, base.en 0.00%, small.en 3.78%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #f5c331 0.00% 3.78%, #aeb6c3 3.78% 100%);"></div>

Multilingual models with French selected

<div role="img" aria-label="0–100% transcript coverage. tiny 57.51%, base 70.51%, small 83.11%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 57.51%, #16c5b5 57.51% 70.51%, #f5c331 70.51% 83.11%, #aeb6c3 83.11% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model      | Language setting | Transcript coverage | Matched transcript tokens | Whisper time |
| ---------- | ---------------- | ------------------: | ------------------------: | -----------: |
| `tiny.en`  | English only     |               0.00% |                0 / 35,664 |         3:22 |
| `tiny`     | French           |              57.51% |           21,471 / 37,332 |         3:38 |
| `base.en`  | English only     |               0.00% |                0 / 50,455 |         5:28 |
| `base`     | French           |              70.51% |           25,765 / 36,539 |         5:19 |
| `small.en` | English only     |               3.78% |            1,495 / 39,582 |        13:13 |
| `small`    | French           |              83.11% |           29,748 / 35,792 |         9:19 |

### Le Rouge et le Noir

All six runs used the full audiobook, about 18 hours 39 minutes. With French
selected, `base` gained 15.97 percentage points relative to `tiny`, and `small`
gained 9.23 percentage points relative to `base`.

Both bars span 0–100% coverage. The end of each color marks that model's
coverage.

<!-- markdownlint-disable MD033 -->

<span style="color: #365bf0;">■</span> Tiny
<span style="color: #16c5b5;">■</span> Base
<span style="color: #f5c331;">■</span> Small

English-only models

<div role="img" aria-label="0–100% transcript coverage. tiny.en 0.05%, base.en 0.10%, small.en 0.99%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 0.05%, #16c5b5 0.05% 0.10%, #f5c331 0.10% 0.99%, #aeb6c3 0.99% 100%);"></div>

Multilingual models with French selected

<div role="img" aria-label="0–100% transcript coverage. tiny 54.12%, base 70.09%, small 79.33%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 54.12%, #16c5b5 54.12% 70.09%, #f5c331 70.09% 79.33%, #aeb6c3 79.33% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model      | Language setting | Transcript coverage | Matched transcript tokens | Whisper time |
| ---------- | ---------------- | ------------------: | ------------------------: | -----------: |
| `tiny.en`  | English only     |               0.05% |              98 / 205,057 |        15:42 |
| `tiny`     | French           |              54.12% |         108,042 / 199,623 |        20:17 |
| `base.en`  | English only     |               0.10% |               51 / 51,691 |        10:18 |
| `base`     | French           |              70.09% |         134,323 / 191,634 |        27:30 |
| `small.en` | English only     |               0.99% |              136 / 13,775 |        14:56 |
| `small`    | French           |              79.33% |         152,985 / 192,855 |        49:38 |

<!-- local french trial results end -->
