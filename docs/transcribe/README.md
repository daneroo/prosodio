# Transcribe

Prosodio converts audiobook audio with FFmpeg, transcribes it with whisper.cpp,
and writes WebVTT with `NOTE Provenance` headers for the book and its segments.
The [transcribe app README](../../apps/transcribe/README.md) covers the pipeline
and the batch TUI.

- [Model provenance](model-provenance.md) — available Whisper weights and
  upstream downloads.
- [Multilingual considerations](multilingual-considerations.md) — the one-off
  Italian transcription command and why it lives outside the batch queue.
- [Parallel Whisper benchmark](parallel-whisper-benchmark.md) — throughput and
  per-process latency on Galois.
- [Word alignment experiments](word-align.md) — proposed model-size baseline and
  word timing comparison.
