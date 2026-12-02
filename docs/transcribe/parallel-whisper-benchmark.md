# Parallel Whisper benchmark

Galois is a Mac mini with an Apple M2 Pro and 32 GB of memory. The benchmark
used Homebrew `whisper.cpp` 1.9.6 with `ggml` 1.1.1, the Metal backend, and the
`tiny.en` model.

The benchmark called `whisper-cli` directly on a two-hour audiobook excerpt.
Each sweep converted the clip to a mono 16 kHz WAV and ran a 15-second Whisper
warm-up before timing. Each timed process transcribed the same clip once. The
one-stream trial ran two invocations back to back. Parallel trials started two
or three invocations together. Wall time covers the interval from the first
launch until all VTTs are written. Throughput is total audio duration divided by
wall time, expressed as a realtime multiplier.

All rows use six threads per process. Lower thread counts were slower at every
stream count on this clip.

| Active streams | Transcripts | Wall time (s) | Mean per process (s) | Throughput |
| -------------: | ----------: | ------------: | -------------------: | ---------: |
|              1 |           2 |         196.8 |                 98.4 |      73.2x |
|              2 |           2 |         146.2 |                146.2 |      98.5x |
|              3 |           3 |         111.9 |                111.8 |     193.0x |

One stream had the shortest mean process time, and three streams had the highest
measured throughput. The three-stream sweep ran separately, so the size of the
gain over two streams is provisional.

## Rerun the benchmark

Run from the repository root with `ffmpeg` and `whisper-cli` on `PATH`, a local
model, and an input at least two hours long.
[Benchmark script](../../apps/transcribe/scripts/tools/whisper-parallel-prototype.sh)

```bash
script=apps/transcribe/scripts/tools/whisper-parallel-prototype.sh
audio=/path/to/audiobook.m4b
model=/path/to/ggml-tiny.en.bin

bash "$script" "$audio" "$model" 7200
bash "$script" "$audio" "$model" 7200 3
```

The first command tests one and two active streams. The second tests three
active streams. Both print individual, mean, and batch wall times for each
thread count.
