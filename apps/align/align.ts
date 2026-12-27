// Entry point for sparse VTT–EPUB alignment: align every book of a root and
// keep the counts, align a few, or compare two lists of matching steps.
import process from "node:process";
import { styleText } from "node:util";
import yargs from "yargs";
import { alignConfig, type AlignOptions } from "@prosodio/align";
import type { BookCounts } from "@prosodio/align/evaluation";
import {
  compareBooks,
  countBooks,
  resultsPath,
  runAllBooks,
  type BookFiles,
  type CompareOptions,
  type Progress,
} from "@prosodio/align/runner";
import {
  filterBySearch,
  listBooks,
  type Exclusion,
  type RootBooks,
} from "./lib/books.ts";
import { config } from "./lib/config.ts";
import { bookLine, comparisonLines, totalsLines } from "./lib/print.ts";
import { formatSteps, parseSteps } from "./lib/steps.ts";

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
    .option("compare", {
      type: "string",
      nargs: 2,
      describe:
        'Compare two lists of steps, before and after: phrase lengths with optional gap limits, or "shipped"',
    })
    .option("exclude-nonlinear", {
      type: "boolean",
      default: false,
      describe:
        'Exclude linear="no" spine items (baseline comparison; default includes them)',
    })
    .example('$0 --list -s "culture banks"', "show matching books")
    .example("$0 -r private", "align every book and keep the results")
    .example('$0 -s "culture banks"', "align a few books, keep nothing")
    .example("$0 --compare shipped 6,4,3:60", "what a third step would change")
    .strict()
    .help()
    .parse();

  const search = argv.search ?? "";
  const lists = config.roots
    .filter((r) => argv.root === "all" || r.name === argv.root)
    .map((root) => listBooks(root));
  const align: AlignOptions = {
    includeNonLinearSpineItems: !argv.excludeNonlinear,
  };
  // Typed as one string by yargs, but `nargs: 2` gives a list.
  const compare = argv.compare as unknown as [string, string] | undefined;
  const compared = compare?.map(parseSteps);

  for (const list of lists) {
    if (argv.list) {
      printList(list, search);
      continue;
    }
    const books = printRoot(list, search);
    if (books.length === 0) continue;
    if (compared) {
      const [before, after] = compared;
      await compareSteps(books, { ...align, before: before!, after: after! });
    } else if (search.trim() !== "" || argv.excludeNonlinear) {
      await alignSome(books, align);
    } else {
      await alignAll(list.root.name, books);
    }
  }
}

async function alignAll(root: string, books: BookFiles[]): Promise<void> {
  const path = resultsPath(config.repoRoot, root);
  const started = performance.now();
  const results = await runAllBooks(root, books, path, { onBook: printBook });
  printTotals(results.books);
  const seconds = (performance.now() - started) / 1000;
  console.log(`Took ${seconds.toFixed(0)} s. Results: ${path}`);
}

async function alignSome(
  books: BookFiles[],
  align: AlignOptions,
): Promise<void> {
  printTotals(await countBooks(books, align, { onBook: printBook }));
  console.log("Not a full run: the last results stay as they were.");
}

function printBook({
  done,
  total,
  book,
  result,
  seconds,
}: Progress<BookCounts>) {
  const position = `${done}`.padStart(`${total}`.length);
  console.log(
    `  [${position}/${total}] ${bookLine(book.base, result, seconds)}`,
  );
}

function printTotals(books: BookCounts[]): void {
  console.log(["", ...totalsLines(books, alignConfig.steps)].join("\n"));
}

async function compareSteps(
  books: BookFiles[],
  steps: CompareOptions,
): Promise<void> {
  const changes = await compareBooks(books, steps, {
    onBook: ({ done, total }) => {
      if (process.stderr.isTTY) {
        process.stderr.write(
          `\r  ${done}/${total}${done === total ? "\n" : ""}`,
        );
      }
    },
  });
  const named = changes.map((change, i) => ({
    ...change,
    base: books[i]!.base,
  }));
  console.log(
    `  steps ${formatSteps(steps.before)} compared with ${formatSteps(steps.after)}\n`,
  );
  const red = (text: string) => styleText("red", text);
  console.log(comparisonLines(named, red).join("\n"));
}

/** Says which root and how many books, and returns those to align. */
function printRoot(list: RootBooks, search: string): BookFiles[] {
  console.log(`\n=== ${list.root.name} ===`);
  if (!list.available) {
    console.log("  ! root not found (skipping)");
    return [];
  }
  const books = filterBySearch(list.alignable, search);
  console.log(
    `  ${books.length} of ${list.alignable.length} books; ` +
      `${list.exclusions.length} can't be aligned (--list says why)`,
  );
  return books.map(({ id, base, vtt, epub }) => ({
    id,
    base,
    vttPath: vtt,
    epubPath: epub,
  }));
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
