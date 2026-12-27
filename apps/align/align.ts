// Entry point for sparse VTT–EPUB alignment (epoch 4): list each configured
// root's books that can be aligned, run the matching steps, and write private
// reports (see docs/privacy.md).
import process from "node:process";
import yargs from "yargs";
import { alignBook, type AlignOptions, type StepRecord } from "@prosodio/align";
import {
  filterBySearch,
  listBooks,
  type AlignableBook,
  type Exclusion,
  type RootBooks,
} from "./lib/books.ts";
import { config } from "./lib/config.ts";
import {
  buildBookReport,
  cleanReports,
  ensureReportsRepo,
  summarizeBook,
  writeBookReport,
  writeRunSummary,
  type RunSummary,
} from "./lib/report.ts";

export const APP_NAME = "align";

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `Unknown error: ${String(error)}`;
    console.error(`Error: ${message}`);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const argv = await yargs(process.argv.slice(2))
    .scriptName(APP_NAME)
    .option("search", {
      alias: "s",
      type: "string",
      describe:
        'Filter the books (every word must match, case-insensitive), e.g. -s "culture banks"',
    })
    .option("root", {
      alias: "r",
      type: "string",
      choices: ["all", ...config.roots.map((r) => r.name)],
      default: "all",
      describe: "Scan one root or all",
    })
    .option("list", {
      type: "boolean",
      default: false,
      describe:
        "List the books and those that can't be aligned, without aligning",
    })
    .option("exclude-nonlinear", {
      type: "boolean",
      default: false,
      describe:
        'Exclude linear="no" spine items (baseline comparison; default includes them)',
    })
    .example('$0 --list -s "culture banks"', "show matching books")
    .example("$0 -r fixtures", "align the committed fixtures")
    .example("$0", "align every book in every root")
    .strict()
    .help()
    .parse();

  const roots = config.roots.filter(
    (r) => argv.root === "all" || r.name === argv.root,
  );
  const lists = roots.map((root) => listBooks(root));
  const search = argv.search ?? "";

  for (const list of lists) {
    printList(list, search);
  }
  if (argv.list) return;

  await runAlignments(lists, search, argv.root === "all", {
    includeNonLinearSpineItems: !argv.excludeNonlinear,
  });
}

async function runAlignments(
  lists: RootBooks[],
  search: string,
  allRoots: boolean,
  options: AlignOptions,
): Promise<void> {
  ensureReportsRepo(config.reportsDir);
  // An unfiltered all-roots run is a full regeneration: drop stale reports,
  // preserve the nested .git. Filtered runs upsert only what they process.
  if (allRoots && search.trim().length === 0) {
    cleanReports(config.reportsDir);
  }

  const summary: RunSummary = {
    books: [],
    exclusions: lists.flatMap((list) =>
      list.exclusions.map((e) => ({
        root: e.root,
        kind: e.kind,
        base: e.base,
      })),
    ),
    search: search.trim().length > 0 ? search : null,
  };

  console.log("");
  for (const list of lists) {
    for (const book of filterBySearch(list.alignable, search)) {
      const result = await alignOne(book, options);
      summary.books.push(result);
    }
  }
  const summaryPath = writeRunSummary(config.reportsDir, summary);
  console.log(`\nRun summary: ${summaryPath}`);
  console.log(`Books aligned: ${summary.books.length}`);
}

async function alignOne(
  book: AlignableBook,
  options: AlignOptions,
): Promise<ReturnType<typeof summarizeBook>> {
  const vttText = await Bun.file(book.vtt).text();
  const epubBytes = await Bun.file(book.epub).arrayBuffer();
  const alignment = await alignBook(vttText, epubBytes, options);
  const report = buildBookReport(alignment, {
    root: book.root,
    base: book.base,
    vttPath: book.vtt,
    epubPath: book.epub,
    m4bPath: book.m4b,
  });
  const path = writeBookReport(config.reportsDir, report);
  const m = report.metrics;
  console.log(
    `  ${book.base}: spans=${report.spans.length} ` +
      `vtt=${(m.vttCoverage * 100).toFixed(1)}% epub=${(m.epubCoverage * 100).toFixed(1)}% ` +
      `anomalies=${m.anomalies.length} -> ${path}`,
  );
  for (const record of report.steps) printStep(record);
  return summarizeBook(report);
}

function printStep(record: StepRecord): void {
  const runsIn =
    record.gapLimit === undefined ? "" : `, gaps to ${record.gapLimit}`;
  console.log(
    `    step ${record.step} (${record.phraseLength} words${runsIn}): ` +
      `spans=${record.spans} words=+${record.wordsGained} ` +
      `vtt=${(record.vttCoverage * 100).toFixed(1)}%`,
  );
}

function printList(list: RootBooks, search: string): void {
  const { root } = list;
  console.log(`\n=== ${root.name} ===`);
  console.log(`  corpora:        ${root.corporaDir}`);
  console.log(`  transcriptions: ${root.transcriptionsDir}`);
  if (!list.available) {
    console.log("  ! root not found (skipping)");
    return;
  }
  const books = filterBySearch(list.alignable, search);
  const filtered = list.alignable.length - books.length;
  console.log("");
  for (const book of books) {
    console.log(`  + ${book.base}`);
  }
  for (const exclusion of list.exclusions) {
    printExclusion(exclusion);
  }
  console.log("\n  -- summary --");
  console.log(`  books:    ${books.length}`);
  const counts = new Map<Exclusion["kind"], number>();
  for (const e of list.exclusions) {
    counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  }
  for (const [kind, count] of counts) {
    console.log(`  ${kind}: ${count}`);
  }
  if (filtered > 0) console.log(`  filtered: ${filtered}`);
}

function printExclusion(exclusion: Exclusion): void {
  console.log(`  x ${exclusion.base}`);
  console.log(`    ${reasonOf(exclusion)}`);
}

function reasonOf(exclusion: Exclusion): string {
  switch (exclusion.kind) {
    case "no-m4b":
      return "transcript without an audiobook of that name";
    case "no-epub":
      return `no EPUB beside ${exclusion.m4b}`;
    default:
      return exclusion.detail;
  }
}
