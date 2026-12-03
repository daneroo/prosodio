# Multilingual transcription

## Preliminary conclusion

On the Italian audiobook, selecting multilingual weights with Italian specified
made the biggest difference. At the same model size, transcript coverage rose
from 7.75% with `small.en` to 95.20% with multilingual `small`. Model size also
mattered among the Italian runs. Coverage rose from 74.67% with `tiny` to 89.03%
with `base` and 95.20% with `small`.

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

The command writes the usual VTT with provenance headers to
`data/transcribe/output/`. In both the book and segment headers, `model: "tiny"`
identifies a multilingual run, and `model: "tiny.en"` identifies an English-only
run. The run's `runconfig.json` records the exact language override.

To compare against `tiny.en`, save the baseline VTT outside the output directory
before replacing it, then compare both runs against the same EPUB.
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

The four variants for each book use ordinary cue timing and Align CLI with the
same EPUB. The multilingual runs explicitly select French. Whisper time excludes
audio conversion and alignment.

### Candide

All four runs used the full audiobook, about 3 hours 53 minutes. With French
selected, `base` improved transcript coverage by 13.00 percentage points over
`tiny`, adding 4,294 matched tokens in 1:41 more Whisper time.

Both bars span 0–100% coverage. The end of each color marks that model's
coverage.

<!-- markdownlint-disable MD033 -->

<span style="color: #365bf0;">■</span> Tiny
<span style="color: #16c5b5;">■</span> Base

English-only models

<div role="img" aria-label="English-only models on a 0–100% scale. tiny.en 0.00%, base.en 0.00%." style="height: 16px; border-radius: 4px; background: #aeb6c3;"></div>

Multilingual models with French selected

<div role="img" aria-label="Multilingual models with French selected on a 0–100% scale. tiny 57.51%, base 70.51%." style="height: 16px; border-radius: 4px; background: linear-gradient(to right, #365bf0 0% 57.51%, #16c5b5 57.51% 70.51%, #aeb6c3 70.51% 100%);"></div>

<!-- markdownlint-enable MD033 -->

| Model     | Language setting | Transcript coverage | Matched transcript tokens | Whisper time |
| --------- | ---------------- | ------------------: | ------------------------: | -----------: |
| `tiny.en` | English only     |               0.00% |                0 / 35,664 |         3:22 |
| `tiny`    | French           |              57.51% |           21,471 / 37,332 |         3:38 |
| `base.en` | English only     |               0.00% |                0 / 50,455 |         5:28 |
| `base`    | French           |              70.51% |           25,765 / 36,539 |         5:19 |
