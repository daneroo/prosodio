# Before the TUI restart

Engine changes so a TUI can drive `runWhisper` from outside, using the existing
task → monitor → reporter design.

- [x] Children never read the terminal: ffmpeg `-nostdin`, and `runTask` `stdio`
      `inherit` → `ignore` (#76)
- [x] Move the stderr reporter out of the engine into the CLI. `runWhisper`
      takes a reporter through `RunDeps` and defaults to the no-op one. `quiet`
      is removed (#78).
- [x] Cancellation for "stop now": pass an `AbortSignal` from `runWhisper` to
      `runTask`'s `spawn`. Test it with a `sleep` child (#82). A child killed by
      a signal now fails instead of counting as success (#80).
- [x] Write cache entries (WAV, segment VTT) and the final VTT under a temporary
      name, then rename. A killed copy must not leave a file under the real name
      (#84). No fsync: the homelab is behind two UPSes in series.
- [ ] Then grill the TUI: one-sentence goal, the Pick and Run screens in words,
      an OpenTUI prototype judged in a real terminal. Old work:
      `transcribe-tui-disaster-codex`, spec #66. The TUI replaces `do-series.sh`
      (batch) and `show-performance.sh` (processed listing).
- Decided, no change:
  - Progress stays advisory text. A reporter parses numbers only if it needs
    them, for example to estimate time remaining.
  - A line split across two pipe chunks costs at most one missed progress
    update.
