# Transcribe

Audio transcription tool using whisper.cpp with automatic segmentation for long
files.

## Usage

```bash
# Navigate to (this) transcribe directory
cd apps/transcribe

## Run from workspaces root (../.. == prosodio repo root)
# CI (format + lint + check + test)
(cd ../.. && bun run ci)
# to fix any formatting errors
(cd ../.. && bun run fmt)
# Run long e2e tests (skipped by default)
(cd ../.. && bun run test:e2e)
# or e2e specific to this app
RUN_E2E_TESTS=1 bun test

# Help and options
bun run transcribe.ts -h

# Transcribe an audiobook into its corpus's transcriptions folder
bun run transcribe.ts -i /path/to/audiobooks/Book/Book.m4b
# A trial run goes elsewhere: -o is required
bun run transcribe.ts -i Book.m4b --duration 25m -o /tmp/trial

# Demo script (full + segmented runs w/wo cache)
./scripts/demo/demo.sh

# Batch transcribe audiobooks: full-screen TUI (see below)
bun run transcribe.ts --tui

# Performance chart (scatter plot derived from .vtt provenance headers)
./scripts/many/show-performance.sh -o /tmp/perf.png
```

### TUI

`bun run transcribe.ts --tui` (no other option) lists the untranscribed books of
the private corpus, queues them, and transcribes one at a time with the CLI's
defaults. The queue starts stopped and lasts for the session.

| Key             | Does                                                 |
| --------------- | ---------------------------------------------------- |
| `⏎`             | queue / unqueue the selected book                    |
| `A`             | queue every shown book (asks first)                  |
| `/` `e` `o` `d` | search, ebook required/any, sort, duration column    |
| `Del` `⌫`       | remove a waiting book (Queue view)                   |
| `S`             | start; stop after this book; again: stop now         |
| `X` `T`         | clean cache and work (asks first); toggle auto-clean |
| `Tab` `⇧Tab`    | cycle views: Untranscribed, Queue, Failed            |
| `↑` `↓` `PgUp`… | move the selection                                   |
| `q`             | quit (refused while a book runs)                     |
| `Ctrl+C`        | like `S` until the queue is stopped, then quit       |

---

## Overview

**Purpose:** Transcribe long-form audiobooks (`.m4b`) into WebVTT (`.vtt`)
subtitle files with timestamps.

**Key capability:** Handles arbitrarily long audio by splitting into segments
(max 37 hours each due to WAV format limits), transcribing each segment, then
stitching results together.

---

## Architecture

### Core Flow

```txt
INPUT FILE (any format: mp3, m4b, flac, etc.)
    │
    ├──► ffprobe → getAudioDurationSec()
    │
    ▼
┌────────────────────────────────────────────────────────┐
│  SINGLE SEGMENT (audioDurationSec <= 37h)              │
│  ┌─────────────┐    ┌─────────────┐                    │
│  │  to-wav     │───►│ transcribe  │───► OUTPUT.vtt     │
│  │  (ffmpeg)   │    │ (whisper)   │                    │
│  │  [cached]   │    │  [cached]   │                    │
│  └─────────────┘    └─────────────┘                    │
└────────────────────────────────────────────────────────┘
    │
    ├──► audioDurationSec > 37h ? SPLIT INTO SEGMENTS
    │
    ▼
┌────────────────────────────────────────────────────────┐
│  MULTI-SEGMENT (N segments, N ≥ 2)                     │
│                                                        │
│  ┌─────────┐   ┌─────────┐                             │
│  │seg0.wav │──►│seg0.vtt │                             │
│  │(ffmpeg) │   │(whisper)│                             │
│  │[cached] │   │[cached] │                             │
│  └─────────┘   └────┬────┘                             │
│  ┌─────────┐   ┌─────────┐                             │
│  │seg1.wav │──►│seg1.vtt │                             │
│  │(ffmpeg) │   │(whisper)│                             │
│  │[cached] │   │[cached] │                             │
│  └─────────┘   └────┬────┘                             │
│       ...           ...                                │
│  ┌─────────┐   ┌─────────┐        ┌─────────┐          │
│  │segN.wav │──►│segN.vtt │───────►│  stitch │───► OUT  │
│  │(ffmpeg) │   │(whisper)│        │         │          │
│  │[cached] │   │[cached] │        └─────────┘          │
│  └─────────┘   └─────────┘                             │
└────────────────────────────────────────────────────────┘
```

### Stitching

`stitchSegments(...)` handles transcriptions uniformly. (single and multi
segment transcriptions)

We intentionally keep the top-level stitched `NOTE Provenance` header pointing
to the original input (`.m4b`), even when there is only one generated segment
`.wav`.

`stitchSegments(...)` behavior:

- Reads each existing segment `.vtt` file
- Extracts per-segment header provenance
- Calls `stitchVttConcat(...)` to shift cues by each segment `startSec` and
  concatenate
- Builds `segmentBoundaries` to map each source segment to its first cue index
  in the final file
- Merges provenance into per-segment records (`input`, `segment`, `startSec`,
  plus transcribe metadata)
- Computes `elapsedMs` total only when all segments provide finite `elapsedMs`
- Writes the final `.vtt` with one stitched header provenance block plus all
  segment provenance blocks
- `stitchSegments(...)` is NOT currently not modeled as a `Task`

### Caching

Two-level cache speeds up re-runs:

**WAV Cache** (`data/transcribe/cache/wav/`):

```txt
hobbit-seg00-d10m.wav
│      │    │    │
│      │    │    └── Extension
│      │    └── Duration label (d10m = 10 minutes)
│      └── Segment number (2 digits, zero-padded)
└── Input base name (no extension)
```

- Reusable across all models and runs
- Lifetime: Permanent

**VTT Cache** (`data/transcribe/cache/vtt/`):

```txt
hobbit-seg00-d10m-mtiny-en-wt0.vtt
│      │    │    │       │   │
│      │    │    │       │   └── Word timestamps (wt0=off, wt1=on)
│      │    │    │       └── Model (dots → dashes)
│      │    │    └── Duration label prefix
│      │    └── Duration label
│      └── Segment number
└── Input base name
```

- Model-specific and word-timestamp-specific
- Lifetime: Permanent

---

## File Structure

VTT parsing, stitching, and schema live in the `@prosodio/vtt` package; this app
keeps only `lib/vtt-writer.ts`, the serializer over it.

```txt
apps/transcribe/
├── transcribe.ts             # CLI entry point
├── lib/
│   ├── destination.ts        # Where a run may write, and --overwrite
│   ├── runners.ts            # Pipeline orchestration
│   ├── task.ts               # Task abstraction + factories
│   ├── vtt-writer.ts         # Serialize @prosodio/vtt artifacts to .vtt text
│   ├── segmentation.ts       # Segment geometry
│   ├── cache.ts              # WAV/VTT caching
│   ├── audio.ts              # ffprobe duration check
│   ├── duration.ts           # Time parsing/formatting
│   ├── progress.ts           # Progress reporting
│   ├── preflight.ts          # Dependency checks
│   ├── tui/                  # --tui: library, queue, screen (OpenTUI)
│   └── simpler-recursive.ts  # Prototype: simplified segmentation
└── scripts/
    ├── demo/                 # End-to-end demo
    ├── many/                 # show-performance
    └── tools/                # VTT compare / monotonicity
```

---

## Design Decisions & Constraints

### Locked Decisions (Hard Constraints)

- **37-hour segment limit**
  - Constraint: WAV format (RIFF) has a 32-bit size limit
  - Calculation: 4GB / (16000 Hz × 2 bytes × 1 channel) ≈ 37 hours
  - This is a hard format limit, not arbitrary

- **Sequential execution**
  - WAV conversion and transcription run one segment at a time
  - Reason: memory usage (whisper.cpp can use significant RAM)

- **Caching strategy**
  - WAV and VTT caches use different keys
  - WAV cache entries are reusable across models; VTT cache entries are
    model-specific
  - Cache is permanent (lifecycle should be addressed) with cleanup criteria

- **VTT output format**
  - Output is always `.vtt` (not `.srt` or other subtitle formats)
  - Metadata is recorded in `NOTE Provenance` `.vtt`blocks with embeded `.json`

- **Final stitching pass**
  - `stitchSegments(...)` is always called after transcription tasks complete

### Flexible Areas (Open to Change)

- **Task abstraction boundaries**
  - Current: `task.ts` mixes task models, process execution, and monitor
    behavior
  - Goal: separate core task data from process/monitor plumbing where possible

- **Interface/type surface area**
  - Current: 24 interface/type declarations across 5 core files (23 exported)
  - This is a code smell for potential over-abstraction
  - Open question: which types are true boundaries vs internal complexity
