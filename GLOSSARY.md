# Prosodio

Prosodio manages, aligns and plays audiobooks alongside their ebooks on a
synchronized timeline. Bookplayer is the app that plays them; to its users it
presents itself as Prosodio.

## Positions

**Audio position**: Seconds into the audiobook. It comes from Bookplayer's own
audio or, in follow mode, from the remote clock.\
_Avoid_: playhead, book position, book time, current time

**Ebook position**: A place in the EPUB, down to the word the alignment maps the
audio position to.\
_Avoid_: reading position, book position, location

**Rate**: Audio seconds per real (wall-clock) second; the listener's playback
speed. A setting with steps of 0.05; in follow mode the remote clock measures it
from ticks and snaps it to the nearest step.\
_Avoid_: speed multiplier, pace

**Listening time**: Real time spent listening: audio seconds divided by the
rate. The bottom bar shows positions and time left in it.\
_Avoid_: real time left, adjusted time

**Link**: The state in which the ebook panel keeps the ebook position on the
active word as the audio position moves. Navigating the ebook by hand unlinks
it.\
_Avoid_: follow, reader follow, tracking

## Transcript and alignment

**Cue**: One timed segment of the VTT transcript: a start time, an end time and
its text. The smallest unit the VTT has.\
_Avoid_: line, subtitle, caption

**Active cue**: The cue whose time range holds the audio position; the one the
transcript panel highlights.\
_Avoid_: current line, current cue

**Active word**: The VTT word whose time range holds the audio position. An
active word the alignment did not match to the ebook has no ebook position.\
_Avoid_: current word

**Span**: A run of consecutive VTT words matched to a run of consecutive ebook
words.

**Gap**: What lies between two spans, or before the first or after the last, on
both the VTT and the ebook side. It can be empty on either side.\
_Avoid_: hole, miss

**Place**: One span or one gap of a book, as the lab lists it: its time, its
words with some around them, and a link that opens a visit there.\
_Avoid_: location, spot, occurrence

**VTT coverage**: The share of the VTT's words that fall inside spans. It is
measured from the transcript side: how much of what is heard is found in the
ebook.\
_Avoid_: coverage (unqualified), narration %

**Ebook coverage**: The share of the ebook's words that fall inside spans. It is
measured from the ebook side: how much of what is written is heard.\
_Avoid_: coverage (unqualified), book %

**Matching step**: One stage of the alignment, with its own phrase length and
gap limit. Steps run in order; each only adds spans inside the gaps the earlier
ones left.\
_Avoid_: pass, phase, stage

**Chance rate**: How often a matching step pairs unrelated text: the words it
matches with deliberately wrong ebook text, per 100 with the right text. It
shows where a step becomes risky; it is not the share of wrong matches.\
_Avoid_: error rate, luck

**Judged sample**: Randomly drawn matches of one matching step, each judged on
whether the narrator was reading that ebook word at that moment. The only
evidence of how many matches are wrong.\
_Avoid_: accuracy test

**Draw**: The matches drawn together for judging: one matching step, one seed.
The same seed, number of matches and books give the same draw. A match's number
counts from 1 in the draw's order.\
_Avoid_: batch, sample file

**Verdict**: What one judge says of a drawn match: right, or wrong with its
cause, and any doubt. Where Daniel decides, that is the **ruling**.\
_Avoid_: score, label

## Transcription

Terms of the transcribe app. Inside its TUI they may appear without the
"transcription" prefix.

**Untranscribed book**: An audiobook with no transcript yet: no VTT with its
name among the transcripts.\
_Avoid_: available, pending, todo

**Transcribed book**: An audiobook with a transcript: a VTT with its name among
the transcripts.\
_Avoid_: processed, done

**Transcription rate**: How many times faster than real time a transcription
ran: the audio's duration divided by the time its transcription took (e.g. 67×).
Over several books, their total audio divided by their total time.\
_Avoid_: speedup, throughput

**Transcription queue**: The ordered list of audiobooks waiting to be
transcribed in the current TUI session. It is started or stopped independently
of adding books; stopping lets the book being transcribed finish.\
_Avoid_: queue (outside the TUI), batch, job list

**Transcription cache**: Reusable intermediate results of earlier transcriptions
(the audiobook converted to WAV, transcribed segments), so a repeated
transcription can skip those steps.\
_Avoid_: cache (outside the TUI)

**Transcription work**: One folder per transcription run, holding that run's
intermediate files and logs. Once the run ends it serves only for debugging.\
_Avoid_: work (outside the TUI), scratch, temp

**English-only model**: Whisper weights trained on English alone; their names
end in `.en`. The default for every transcription.\
_Avoid_: en model

**Multilingual model**: Whisper weights that transcribe many languages; their
names have no `.en`. Used for the rare audiobook not in English; with no
language given, the language is detected.\
_Avoid_: intl, auto model, non-en model

## Chapters

**Ebook chapter**: One entry in the EPUB's table of contents: a label and a
chapter target. Entries nested under another entry are ebook chapters too.\
_Avoid_: chapter (unqualified), TOC entry, section, part

**Audio chapter**: A chapter mark in the audiobook file (M4B). Nothing maps
audio chapters to ebook chapters, even when their labels agree.\
_Avoid_: chapter (unqualified)

**Chapter target**: Where a chapter starts: a place in the EPUB for an ebook
chapter, an audio position for an audio chapter.\
_Avoid_: chapter link, href, link (that is the Link)

**Target repair**: Finding an ebook chapter's place in the EPUB as the book
opens, without changing the EPUB, when the chapter target as written leads
nowhere.\
_Avoid_: link repair, fix-up

**Broken chapter**: An ebook chapter whose target still leads nowhere after
target repair.

## Follow mode

**Local mode**: The player mode in which Bookplayer plays the audio itself, in
the same app as the ebook panel and transcript panel. "Local" is only meaningful
as the alternative to follow mode.\
_Avoid_: local (unqualified), standalone mode

**Follow mode**: The player mode in which Bookplayer plays no audio. The audio
plays in another audiobookshelf client, and Bookplayer follows its audio
position from audiobookshelf's ticks, keeping the ebook position on what that
client is playing.\
_Avoid_: remote mode, sync mode, remote follow

**Tick**: In follow mode, one progress report from audiobookshelf: which item is
playing and its audio position, stamped with when it was received.\
_Avoid_: heartbeat, progress update, sync

**Remote clock**: In follow mode, the estimate of the other client's current
audio position, interpolated from the last tick at the rate measured from
ticks.\
_Avoid_: remote player, interpolator

**Freeze**: An inferred pause: the remote clock holds still because an expected
tick has not arrived in time. A pause is never observed directly.\
_Avoid_: pause (for the clock state), stall

**Offset**: A constant lead, in real seconds, added on top of the remote clock
and set per device. It covers network latency plus the lead that reads best.\
_Avoid_: delay, latency, lag

## Bookplayer UI

**Top bar**: The strip across the top of every page: the logo as the link home,
where you are, then actions on the right, the settings icon last.

**Settings panel**: The one place for settings: a narrow column that opens
beside the settings icon, on every page. In the player the bottom bar has the
icon too. Its groups are App (rescan, lab, performance meter, forget the
audiobookshelf key), Ebook (theme, font, trail persistence) and, in the player,
the audio group.\
_Avoid_: settings page, preferences, menu

**Status bar**: The device's strip above the app, with the clock and battery
(iPad, Pixel). Not part of the app: the app can only color it.\
_Avoid_: top bar (for this strip)

**Browser toolbar**: The browser's own address and tab strip (Safari, Brave),
present when Prosodio runs in a tab rather than from the Home Screen icon.\
_Avoid_: top bar (for this strip)

**Ebook panel**: The EPUB and its search, under a line with the ebook chapter on
screen between the page and chapter steps.\
_Avoid_: reader pane, reader band

**Ebook chapter selector**: The ebook panel's list of ebook chapters, opened
from the ebook chapter on screen, which it marks. In follow mode it is only to
look at.\
_Avoid_: chapter selector (unqualified), chapters menu, TOC dropdown

**Ebook navigation**: Any move of the ebook position that the user makes, such
as a page turn, an ebook chapter pick or a search jump. Moves that the link
makes are not ebook navigation.\
_Avoid_: manual navigation, moving by hand

**Word highlight**: The mark on the active word's ebook position in the ebook
panel, drawn over the text without moving it.\
_Avoid_: highlight box, cursor

**Word trail**: The word highlights of the words just read, fading out behind
the active word.\
_Avoid_: trail (unqualified), ghost, afterglow

**Trail persistence**: How long a word highlight takes to fade away once its
word is no longer active; zero means no word trail.\
_Avoid_: fade, decay, afterglow

**Transcript panel**: The panel beside the ebook panel that lists the cues and
follows the audio position. It shows one of two views: the alignment view or the
cues view.\
_Avoid_: alignment panel, transcript strip

**Alignment view**: The transcript panel's view of the cues annotated with how
each word matched the ebook, and on request by which matching step. Always say
"alignment view", never just "alignment", which is the matching data itself.

**Cues view**: The transcript panel's view of the cues as the VTT has them,
without anything from the ebook. Always say "cues view", never just "cues".\
_Avoid_: plain view, transcript view

**Visit**: Opening a book in the player at a given time, from a link, to look at
one place. It leaves the saved audio position alone. Local mode only.\
_Avoid_: preview, peek, inspection

**Bottom bar**: The strip across the bottom of the player: the rate, and the
position and time left in the audio chapter and in the book. Before them, local
mode has the play button; follow mode has the state of the connection and the
remote clock, and the time since the last tick.\
_Avoid_: dock, follow panel, follow bar

**Audio group**: The settings panel's group for the audio. In local mode: skips,
speed and volume for Bookplayer's own audio. In follow mode: offset and stop
following.\
_Avoid_: audio control panel, transport

**Link toggle**: The button that links and unlinks, on the ebook panel's bottom
edge: faint while linked, prominent when unlinked. Local mode only.\
_Avoid_: follow button, sync button

## Logo

One design effort in three sizes, each its own thing: logo (SM), staff logo
(MD), hero logo (Hero). The logo is used in three forms: bare, on a tile, or in
the lockup. A tile and a lockup each contain the logo; neither is the logo.

**Logo**: Prosodio's symbol: a pilcrow with sound waves radiating from it —
prose and the voice reading it. Bare, it has no background and takes the color
of the page it sits on.\
_Avoid_: mark, icon, glyph

**Tile**: The logo on its own opaque square background, in the logo's own
colors, for places with no page behind it (favicon, Home Screen icon).\
_Avoid_: app icon, badge

**Lockup**: The logo with the name "Prosodio" beside it, in the logo's own font
and colors; the app's identity in the home page's top bar. It holds the logo,
never a tile.\
_Avoid_: brand, wordmark, logo with title

**Small variant**: The simplified logo, with fewer and heavier sound waves,
drawn wherever the logo is small: bare, on a tile, or in the lockup.

**Tile scheme**: A tile's logo color on its background, read as "‹logo› on
‹background›".

**Finish**: How a tile's background is lit: flat, sheen or glass.

**Staff logo**: The pilcrow as clef at the head of a musical staff, with letters
and notes on the lines; for medium and large sizes.

**Hero logo**: The pilcrow as clef at the head of a ruled page, with a famous
book's opening lines written on the staff; a page-scale illustration.

## Tickets and T3 Code

**Spec**: A parent GitHub issue describing a feature to deliver through a set of
tickets.

**Ticket**: A child GitHub issue of a spec, with its own acceptance criteria.

**Thread**: A T3 Code conversation.\
_Avoid_: session

**Owner**: Daniel. The T3 skill says "the owner"; elsewhere, say Daniel.

**Coordinator**: The T3 Code thread where Daniel starts a spec. It assigns
tickets one at a time, checks the results and reports back.

**Implementer**: A separate top-level T3 Code thread that works on one ticket.

**T3 run**: One turn in a T3 Code thread; a thread can span several.\
_Avoid_: run (unqualified)
