/**
 * L3 locate-coverage sweep (docs/bookplayer/locate-sweep.md; all-tokens mode
 * added by plan thoughts/plans/lab-routes-refined.md, S5/D5). The empirical
 * answer to "does EVERY EPUB token produce a WORKING epubcfi in the real
 * browser through the real epub.js": for each token, resolve its DOM path, run
 * the text guard, generate a CFI, and round-trip it (`new EpubCFI(cfi)` ->
 * `toRange` -> text compare) against a section epub.js actually parsed.
 * Section-level parity (L2, checked once per section) is recorded alongside but
 * does not gate the per-token loop — this sweep MEASURES, it does not
 * short-circuit.
 *
 * Two sweep sources (`SweepSource`, exported below): "matched" walks only
 * epub tokens paired to a vtt token by `artifact.match.spans`; "all" walks
 * every epub token seq 0..N, paired or not. Both reuse the one fetched
 * artifact. The text guard compares a paired token with the word that was
 * spoken. An unpaired one has nothing to be compared with (the artifact
 * carries no raw epub text, only DOM-locator columns); every other check
 * still runs for it.
 *
 * Dev-only tool (see routes/lab.locate.$bookId.tsx), never run in CI: it
 * needs a browser + a served book. Browser-only module — epubjs is dynamic-
 * imported inside sweepBook, never at module scope (same rule as
 * EpubReader.tsx), so this file stays safe to import from a route module
 * that may also be touched by SSR analysis.
 */

import {
  checkSectionParity,
  diagnoseRangeFromDomPath,
  normalizeText,
  tokenRaw,
} from "@prosodio/align/browser";
import type {
  AlignmentArtifact,
  DomTokenLocator,
  SectionParityResult,
} from "@prosodio/align/browser";
import type { Book, EpubCFI } from "epubjs";

/** The EpubCFI class's constructor shape — `typeof import("epubjs").EpubCFI`
 * as a value type isn't allowed (consistent-type-imports), so this is spelled
 * out from the imported instance type instead. */
interface EpubCFIConstructor {
  new (cfiFrom?: string | Range | Node, base?: string | object): EpubCFI;
}

export interface SweepSectionReport {
  href: string;
  // Derived from the artifact so the union can't drift from the schema.
  parseMode: AlignmentArtifact["epub"]["spines"][number]["parseMode"];
  extensionPredictedMode: "xhtml" | "html" | "unknown";
  parity:
    | SectionParityResult
    | {
        ok: false;
        reason: "section-not-found" | "section-load-failed" | "section-threw";
      };
  tokens: number;
  ok: number;
  /** Capped at 20 — the sweep reports enough to triage, not every failure. */
  failures: Array<{
    epubSeq: number;
    step: "path" | "text" | "cfi" | "roundtrip";
    detail: unknown;
  }>;
}

/** "matched": the epub tokens paired to a vtt token. "all": every one. */
export type SweepSource = "matched" | "all";

export interface SweepReport {
  bookId: string;
  source: SweepSource;
  totals: { sections: number; tokens: number; ok: number; failed: number };
  sections: SweepSectionReport[];
}

const MAX_FAILURES_PER_SECTION = 20;

/** One EPUB token to sweep, with the VTT token it is paired to, if any. */
interface SweepToken {
  epubSeq: number;
  vttSeq: number | null;
  /** Set by the sweep, when every check passed. */
  ok: boolean;
}

/** The tokens of the source, grouped by their spineIndex column. */
function groupTokensBySpine(
  artifact: AlignmentArtifact,
  source: SweepSource,
): Map<number, Array<SweepToken>> {
  // Spans never overlap and are as wide on both sides, so the pairs follow from
  // their starts (deriveEpubSeq in reverse).
  const vttSeqs = new Map<number, number>();
  for (const span of artifact.match.spans) {
    for (let epubSeq = span.epubStart; epubSeq < span.epubEnd; epubSeq++) {
      vttSeqs.set(epubSeq, span.vttStart + (epubSeq - span.epubStart));
    }
  }
  const bySpine = new Map<number, Array<SweepToken>>();
  for (const [epubSeq, spine] of artifact.epub.tokens.spineIndex.entries()) {
    const vttSeq = vttSeqs.get(epubSeq) ?? null;
    if (source === "matched" && vttSeq === null) continue;
    let list = bySpine.get(spine);
    if (!list) {
      list = [];
      bySpine.set(spine, list);
    }
    list.push({ epubSeq, vttSeq, ok: false });
  }
  return bySpine;
}

function extensionPredictedMode(href: string): "xhtml" | "html" | "unknown" {
  const match = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(href);
  const ext = match?.[1]?.toLowerCase();
  if (ext === "xhtml" || ext === "xht") return "xhtml";
  if (ext === "html" || ext === "htm") return "html";
  return "unknown";
}

// epubjs's Spine type hides its sections; mirrors EpubReader.tsx's
// SpineItemLike (same runtime shape, only the members this sweep needs).
interface SpineItemLike {
  href: string;
  load: (loader: unknown) => Promise<unknown>;
  unload: () => void;
  document?: Document;
  cfiFromRange: (range: Range) => string;
}

function spineItems(book: Book): Array<SpineItemLike> {
  return (book.spine as unknown as { spineItems: Array<SpineItemLike> })
    .spineItems;
}

/** All-failed report for a section that couldn't be loaded at all — every
 * swept token in it counts as failed with step "path", capped like any
 * other failures list. */
function unresolvedSectionReport(
  spine: AlignmentArtifact["epub"]["spines"][number],
  swept: Array<SweepToken>,
  reason: "section-not-found" | "section-load-failed" | "section-threw",
  detail: unknown,
): SweepSectionReport {
  return {
    href: spine.href,
    parseMode: spine.parseMode,
    extensionPredictedMode: extensionPredictedMode(spine.href),
    parity: { ok: false, reason },
    tokens: swept.length,
    ok: 0,
    failures: swept.slice(0, MAX_FAILURES_PER_SECTION).map((token) => ({
      epubSeq: token.epubSeq,
      step: "path" as const,
      detail,
    })),
  };
}

async function sweepSection(
  book: Book,
  EpubCFICtor: EpubCFIConstructor,
  artifact: AlignmentArtifact,
  spine: AlignmentArtifact["epub"]["spines"][number],
  swept: Array<SweepToken>,
): Promise<SweepSectionReport> {
  // Extraction hrefs and epub.js spine hrefs can differ by a base dir
  // prefix; match on either suffix (same rule as EpubReader.locate).
  const section = spineItems(book).find(
    (item) => item.href.endsWith(spine.href) || spine.href.endsWith(item.href),
  );
  if (!section) {
    return unresolvedSectionReport(spine, swept, "section-not-found", {
      requestedSpineHref: spine.href,
      spineHrefs: spineItems(book).map((item) => item.href),
    });
  }

  try {
    await section.load(book.load.bind(book));
  } catch (error) {
    return unresolvedSectionReport(spine, swept, "section-load-failed", {
      sectionHref: section.href,
      error,
    });
  }

  try {
    const document = section.document;
    if (!document) {
      return unresolvedSectionReport(spine, swept, "section-load-failed", {
        sectionHref: section.href,
        reason: "section-document-missing",
      });
    }

    const parity = checkSectionParity(
      document,
      spine.segPaths,
      spine.segTextLen,
    );

    const failures: SweepSectionReport["failures"] = [];
    const pushFailure = (
      epubSeq: number,
      step: "path" | "text" | "cfi" | "roundtrip",
      detail: unknown,
    ) => {
      if (failures.length < MAX_FAILURES_PER_SECTION) {
        failures.push({ epubSeq, step, detail });
      }
    };

    let ok = 0;
    const { tokens } = artifact.epub;
    for (const token of swept) {
      const { epubSeq, vttSeq } = token;
      const startSeg = tokens.startSeg[epubSeq];
      const startOffset = tokens.startOffset[epubSeq];
      const endSeg = tokens.endSeg[epubSeq];
      const endOffset = tokens.endOffset[epubSeq];
      if (
        startSeg === undefined ||
        startOffset === undefined ||
        endSeg === undefined ||
        endOffset === undefined
      ) {
        // Defensive; the artifact schema already guarantees these columns
        // are populated for every epubSeq in range.
        pushFailure(epubSeq, "path", { reason: "missing-locator-columns" });
        continue;
      }
      const loc: DomTokenLocator = { startSeg, startOffset, endSeg, endOffset };

      const diagnostic = diagnoseRangeFromDomPath(
        document,
        spine.segPaths,
        loc,
      );
      if (!diagnostic.ok) {
        pushFailure(epubSeq, "path", diagnostic.failure);
        continue;
      }
      const { range } = diagnostic;

      const actual = normalizeText(range.toString()).text;
      // The text guard's expected text is the VTT-side ground truth — an
      // independent source that catches DOM/alignment corruption. An unpaired
      // token has none (see the module doc).
      if (vttSeq !== null) {
        const expected = normalizeText(tokenRaw(artifact.vtt, vttSeq)).text;
        if (actual !== expected) {
          pushFailure(epubSeq, "text", { expected, actual });
          continue;
        }
      }

      let cfi: string;
      try {
        cfi = section.cfiFromRange(range);
      } catch (error) {
        pushFailure(epubSeq, "cfi", error);
        continue;
      }

      try {
        const cfiObj = new EpubCFICtor(cfi);
        // The .d.ts claims toRange always returns a Range; epub.js's runtime
        // can hand back undefined when it can't find the node — treat both
        // as a roundtrip failure rather than trust the (inaccurate) type.
        const rtRange: Range | null | undefined = cfiObj.toRange(document);
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- the .d.ts's non-nullable return type is inaccurate; guard the real runtime behavior.
        if (!rtRange) {
          pushFailure(epubSeq, "roundtrip", { reason: "empty-range", cfi });
          continue;
        }
        const rtText = normalizeText(rtRange.toString()).text;
        if (rtText !== actual) {
          pushFailure(epubSeq, "roundtrip", {
            reason: "text-mismatch",
            expected: actual,
            actual: rtText,
            cfi,
          });
          continue;
        }
      } catch (error) {
        pushFailure(epubSeq, "roundtrip", { reason: "threw", error, cfi });
        continue;
      }

      token.ok = true;
      ok++;
    }

    return {
      href: spine.href,
      parseMode: spine.parseMode,
      extensionPredictedMode: extensionPredictedMode(spine.href),
      parity,
      tokens: swept.length,
      ok,
      failures,
    };
  } finally {
    try {
      section.unload();
    } catch {
      /* ignore unload noise */
    }
  }
}

/**
 * Sweep EPUB tokens in a book — matched-only or every token, per `source` —
 * resolve, guard, CFI-generate, and round-trip each one against the real
 * epub.js section it belongs to. One section at a time (load -> check ->
 * unload) to keep memory bounded on long books. `matched` counts the paired
 * tokens among the ones swept, so one "all" sweep answers for both sources.
 */
export async function sweepBook(
  artifact: AlignmentArtifact,
  epubUrl: string,
  source: SweepSource,
  onProgress?: (done: number, total: number, href: string) => void,
): Promise<SweepReport & { matched: { tokens: number; failed: number } }> {
  // epubUrl is always `/api/epub/${bookId}` (see routes/lab.locate.$bookId.tsx)
  // — the bookId is its last path segment.
  const bookId = epubUrl.split("/").filter(Boolean).pop() ?? "";

  const bySpine = groupTokensBySpine(artifact, source);
  const spineIndices = [...bySpine.keys()].sort((a, b) => a - b);
  const total = spineIndices.length;

  const { default: ePub, EpubCFI } = await import("epubjs");
  const book = ePub(epubUrl, { openAs: "epub" });
  await book.ready;

  const sections: Array<SweepSectionReport> = [];
  const matchedCounts = { tokens: 0, failed: 0 };
  try {
    let done = 0;
    for (const spineIndex of spineIndices) {
      const spine = artifact.epub.spines[spineIndex];
      const swept = bySpine.get(spineIndex);
      if (!spine || !swept) continue; // defensive; schema guarantees range

      let report: SweepSectionReport;
      try {
        report = await sweepSection(book, EpubCFI, artifact, spine, swept);
      } catch (error) {
        // Defense-in-depth: an unexpected throw inside sweepSection (e.g. a
        // degenerate parsed document) must not abort the whole book — record
        // this section as errored and keep sweeping the rest.
        report = unresolvedSectionReport(spine, swept, "section-threw", {
          error: String(error),
        });
        for (const token of swept) token.ok = false;
      }
      for (const { vttSeq, ok } of swept) {
        if (vttSeq === null) continue;
        matchedCounts.tokens++;
        if (!ok) matchedCounts.failed++;
      }
      sections.push(report);
      done++;
      onProgress?.(done, total, spine.href);
    }
  } finally {
    try {
      book.destroy();
    } catch {
      /* already torn down */
    }
  }

  const totals = sections.reduce(
    (acc, section) => ({
      sections: acc.sections + 1,
      tokens: acc.tokens + section.tokens,
      ok: acc.ok + section.ok,
      failed: acc.failed + (section.tokens - section.ok),
    }),
    { sections: 0, tokens: 0, ok: 0, failed: 0 },
  );

  return { bookId, source, totals, sections, matched: matchedCounts };
}
