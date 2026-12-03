# Whisper model provenance

Prosodio resolves a model short name to
`data/transcribe/models/ggml-<name>.bin`. The weights are local and gitignored.
The default is `tiny.en`. Check `bun apps/transcribe/transcribe.ts --help` for
the model names accepted by the CLI.

## Downloads

We use the preconverted GGML weights from
[whisper.cpp on Hugging Face](https://huggingface.co/ggerganov/whisper.cpp).
Download the chosen file into `data/transcribe/models/`, by hand or with
whisper.cpp's own download script.
[Upstream download guide](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md)

| Size  | English only                                                                                  | Multilingual                                                                            |
| ----- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Tiny  | [ggml-tiny.en.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny.en.bin)   | [ggml-tiny.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-tiny.bin)   |
| Base  | [ggml-base.en.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.en.bin)   | [ggml-base.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.bin)   |
| Small | [ggml-small.en.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.en.bin) | [ggml-small.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.bin) |
