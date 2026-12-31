# Caching

Derived data may be cached, but is never treated as source. Not everything
derived needs a cache: when computing takes about a second, a small memory in
the running process is enough, and nothing goes stale on disk (bookplayer's
alignments, below).

## Principles

- **Caches live under `data/<app>/cache/`** (gitignored — see
  [file-layout.md](file-layout.md)). A wiped cache must always rebuild from the
  real inputs; nothing downstream may depend on a cache existing.
- **Keyed by a fingerprint of the inputs**, so a stale entry is detectable
  without trusting it — mtime + size (cheap) or a content hash (rename-stable,
  costlier). Compare the fingerprint on every read; on mismatch, rebuild.
- **Versioned.** A schema or semantics change bumps a version that invalidates
  every entry at once — an unchanged fingerprint would otherwise serve
  stale-shaped data. The bump is the invalidation tool; there is one client, so
  it is never a compatibility promise.
- **Always revalidate, never trust blindly.** Serve the cache only after the
  fingerprint/version check passes; a fast not-modified path is fine, a skipped
  check is not.
- **Managed.** A cache on disk that can get large has to show its size and offer
  a way to clean it, as the transcribe TUI does: files and size on screen, `X`
  to clean now, `T` to clean automatically.

## Worked example: the library index

`apps/bookplayer` keeps the scanned library, with the metadata read from each
audiobook, in `data/bookplayer/cache/`, one file per root
(`private.index.json`).

- Fingerprint: each audiobook's path, date and size. A scan reads metadata again
  only where it changed.
- Version: `BOOK_CACHE_VERSION` (`types.ts`), raised when an index saved before
  a change must not be served again.
- One file, rewritten whole, so it doesn't grow with use.

## No cache on disk: alignments

A change to the matcher changes every alignment, and no file date shows it. So
alignments are not written to disk.

- The player's server remembers the last few in memory, keyed by book and its
  two files, transcript and EPUB, each by path and date. A restart empties it,
  and so does a code change on the dev server.
- `rememberedAlignments` in bookplayer's `config.ts` sets how many; 0 turns it
  off. The server logs each use with its size, gzipped as it is held.
- The lab's alignment page of a book always computes. The list page shows the
  results of the last full run, `data/align/cache/<root>.results.json`: counts
  per book, not alignments. Without it, the page offers a new run.
- The ETag is a hash of the content, so the browser downloads again only what
  changed.

If alignments ever go back to disk, that cache has to be managed too.
