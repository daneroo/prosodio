# Recovering Audiobookshelf chapter marks

Working notes from a two-book repair. One-off Python scripts used the Prosodio
VTT and EPUB alignment to estimate chapter starts, checked them against pauses
in the M4B, and wrote a copy of Audiobookshelf's `metadata.json`. Spot checks
against the M4B helped resolve ambiguous boundaries.

## Verify the recording first

Replacing the narration under the same basename can return an old transcription
cache entry. A fresh top-level VTT provenance note can record the new M4B's
duration while the segment note and cues still describe the old recording.
Bookplayer then correctly rebuilds its alignment from those old cues.

- Compare the VTT segment provenance and final cue with the intended M4B.
  Compare the served alignment's provenance and final cue with the published VTT
  before applying chapter marks. When the segment's origin is unclear,
  regenerate it from the intended M4B with the transcription cache bypassed.
- If regenerating through the TUI, move the stale published VTT aside and reopen
  the TUI so the book appears as untranscribed. Make sure the old transcription
  cache entries are out of the way. The transcription CLI can bypass both the
  WAV and VTT caches with `--no-cache`. Bookplayer will rebuild its alignment
  when the published VTT changes.

## Map the chapter starts

- Read the EPUB table of contents (NCX or EPUB 3 navigation document). Resolve
  each chapter target to its spine item and, if present, its fragment. Exclude
  ebook-only entries such as the copyright page.
- Use Bookplayer's `/api/alignment/<bookId>` artifact, also cached under
  `data/bookplayer/cache/`. At each boundary, find the last reliably aligned
  EPUB token in the previous chapter and the first reliably aligned prose token
  in the next chapter. Within a match span, the corresponding VTT token index is
  `vttStart + (epubTokenIndex - epubStart)`. Use `deriveTokenEndTimes` for the
  previous token and `deriveTokenTimes` for the next one. Both helpers are in
  [the alignment package](../../packages/align/src/artifact-derive.ts).
- Use the end of the previous chapter's matched narration as a lower bound and
  the start of the next chapter's matched prose as an upper bound. The heading
  may be spoken, skipped, or mistranscribed. It can even share a VTT cue with
  the previous chapter's final sentence, so use token times to narrow the
  interval and allow for timing error when those times are interpolated.
- Inspect the cues and pauses between the bounds for the transition. Place the
  marker just before the spoken heading when present, or before the opening
  narration when the heading is skipped. If the prior match falls before
  unmatched closing words, keep those words with the previous chapter. Flag
  uncertain transitions for a playback check.
- For a manual spot check, use **Next chapter** in Bookplayer, then click an
  aligned word near the heading. Chapter navigation unlinks the ebook from the
  audio. Clicking the word seeks and relinks it.

The two ElevenReader replacements had a distinct pause of just over two seconds
at each numbered chapter transition after Chapter 1. An alignment match on
either side let us distinguish these chapter transitions from pauses within a
chapter. Short M4B clips on both sides confirmed the spoken text, including the
transition from a narrated frontmatter excerpt into Chapter 1. The marks used
about 150 ms of lead-in before speech resumed. The pause length and lead-in are
observations from these recordings.

## Convert VTT time to M4B playback time

Compare the VTT segment's WAV duration in its provenance with the M4B audio
stream duration. In the earlier repair, some AAC packets advanced the M4B clock
by more than their decoded samples advanced the WAV clock. The offset
accumulated throughout the book. Measure it at each boundary.

```bash
ffprobe -v error -select_streams a:0 -show_entries packet=pts,duration -of csv=p=0 "$m4b"
ffprobe -v error -select_streams a:0 -show_entries stream=sample_rate,time_base,duration -of json "$m4b"
ffmpeg -hide_banner -i "$m4b" -map 0:a:0 -af 'silencedetect=noise=-40dB:d=0.18' -f null -
```

The repair skipped the priming packet and used 1,024 decoded samples per AAC
packet at 24 kHz. Locate the packet containing the VTT time by counting decoded
samples, then add the time within that packet to its M4B presentation timestamp
(PTS). Check the sample count and initial trim for each source. The resulting
M4B times can be refined with the silence scan. Place the mark just before the
spoken heading and spot-check short clips from the original M4B near the
beginning, middle, and end.

## Write and validate the copy

- Use `Frontmatter` at zero when the recording starts with credits or an excerpt
  before Chapter 1. Put the Chapter 1 mark before the heading if spoken, or
  before its opening prose.
- Replace the `chapters` array in a separate copy. Each entry has `id`, `title`,
  `start`, and `end`. Start IDs at zero and increment by one. Times are in
  seconds. Set each end to the next start and the final end to the M4B audio
  stream duration.
- Check that the sequence covers the expected chapters, starts at zero, and has
  positive, contiguous intervals. Compare the remaining metadata fields with the
  source before installing the copy in Audiobookshelf.

Keep book-specific inputs and generated copies in gitignored `data/`. Temporary
copies can be removed after the installed chapter arrays have been verified.

## Consolidation candidate

- Start with the intended M4B, EPUB and Audiobookshelf `metadata.json`. Bind the
  transcription cache and VTT provenance to a source fingerprint, then verify
  the VTT and alignment belong to that recording or regenerate them.
- Generate a chapter list and a review view from the same boundary evidence.
  Show both matched passages, the pause, and the proposed mark. Use brief audio
  checks where the evidence is ambiguous.
- Apply the reviewed list to the JSON and embed the same list in the M4B. Probe
  the output chapter table and tags, and compare the timestamps at the
  container's precision before promoting the pair.

## What to tune on the next book

- Test the boundary search on narrated and skipped headings, shared cues, and
  unmatched closing words. Measure how close each mark lands to the first spoken
  words of its chapter.
- Exercise TOC fragments, multiple chapter entries in one spine item, and
  headings absent from the narration. Surface boundaries that need review.
- Verify the clock conversion on files with edit lists, different frame sizes,
  or VTTs built from multiple WAV segments.
