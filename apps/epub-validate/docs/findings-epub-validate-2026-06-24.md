# EPUB Validate — findings

First written 2026-06-24. Numbers from the full run of 2026-12-31: epub.ts
0.6.10, Storyteller 0.6.3, Chromium 153, Bun 1.5.0.

## Result

831 distinct books, each opened by three readers:

| reader         | opened | failed | EPUB 2, refused | needed jsdom |
| -------------- | -----: | -----: | --------------: | -----------: |
| epubts-node    |    831 |      0 |               0 |            6 |
| epubts-browser |    831 |      0 |               0 |            — |
| storyteller    |    236 |     18 |             577 |            — |

Wherever two readers open the same book, they agree on reading order, file list
and the content of every chapter. What still differs:

| book                                | difference                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| Thud!                               | Table of contents: node 91 entries, browser 6 (finding 1)                               |
| Thousand Autumns of Jacob de Zoet   | Table of contents: node has all 7 parts, browser only 2 entries                         |
| The Reverse Centaur's Guide to Life | Title: Storyteller leaves `&#x2019;` as it is in the file; the other two show the quote |

## Findings

1. **Chromium 153 stops at `&hellip;` in a `toc.ncx`.** The NCX format does not
   define that entity. Chromium 149 skipped it; 153 reports an error and drops
   the rest. Not caused by epub.ts: 0.6.7 gives the same result there. _Thud!_
   is the only book here with such an entity in its NCX. Chapters are not
   affected when their doctype is XHTML 1.1, which defines it.
2. **LinkeDOM cannot find `<opf:metadata>` inside an unprefixed `<package>`.**
   It has no XML namespaces. Six books are written that way and are read with
   jsdom instead: _Valour_, _Four Great Histories_, _Steve Jobs_, _The Malazan
   Empire_, _The Rapture of the Nerds_, _The Veiled Throne_. When the package is
   prefixed too (_Thud!_, _Sourcery_, _Revelation Space_), epub.ts 0.6.9 and
   later can read it. This document used to blame an endless loop in LinkeDOM;
   epub.ts 0.6.7 simply never reported the error.
3. **epub.ts before 0.6.9 cut titles and authors at an entity** under LinkeDOM:
   _Legends & Lattes_ became "Legends". Fixed.
4. **Table of contents links are not compared**, only labels and nesting. A link
   is relative to the contents file, not to the package, so 3338 of them in 92
   books do not match the file list directly. Nearly all are valid.
5. **Storyteller opens EPUB 3 only, and is stricter.** It fails on 18 books with
   "could not read the package document"; epub.ts opens them all.
6. **`Section.render()` is no way to extract text.** It runs epub.ts's display
   hooks, which change the document. Read the file from the archive instead.
7. **Reports are the same from one run to the next** for the same books and
   versions. Temporary paths that Storyteller leaks into its links are replaced
   by `<temp-root>`.

## Books to fix rather than our code

- **Les Rois Maudits – L'intégrale** (Druon): 147 places in the reading order
  cannot be read.
- **Storyteller cannot read the package:** Accursed Kings 1–7 (Druon); The White
  Rose (Cook); Revelation Space, Redemption Ark, Diamond Dogs (Reynolds); The
  Blinding Knife, The Broken Eye (Weeks); Mavericks (Alanson); Nexus (Naam);
  Gentleman Jole (Bujold); Sourcery, Thud! (Pratchett).

## Which readers stay

- **epubts-node:** the one the real pipeline uses.
- **epubts-browser:** the cross-check. It needs Chromium, so it stays out of
  anything deployed.
- **storyteller:** an independent check for EPUB 3, and for working with
  Storyteller later.
