// Entry point for sparse VTT–EPUB alignment: align every book of a root and
// keep the counts, align a few, compare two lists of matching steps, or measure
// what each step matches by chance.

import process from "node:process";
import { styleText } from "node:util";

import { alignConfig, type AlignOptions } from "@prosodio/align";
import type { BookCounts } from "@prosodio/align/evaluation";
import {
  compareBooks,
  countBooks,
  measureChance,
  resultsPath,
  runAllBooks,
  type BookFiles,
  type CompareOptions,
  type Progress,
} from "@prosodio/align/runner";
import yargs from "yargs";

import { listBooks, type Exclusion, type RootBooks } from "./lib/books.ts";
import { config } from "./lib/config.ts";
import {
  bookLine,
  chanceLines,
  comparisonLines,
  totalsLines,
} from "./lib/print.ts";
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
        'Filter the books (every word must match, case-insensitive), e.g. -s "harbor example"',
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
        'Compare two lists of steps, before and after: phrase lengths with optional gap limits (6,4,3:60), or "shipped" for the steps the player uses',
    })
    .option("chance", {
      type: "string",
      describe:
        'Measure how many words each step matches by chance; "shipped" steps unless others are given',
    })
    .option("exclude-nonlinear", {
      type: "boolean",
      default: false,
      describe:
        'Exclude linear="no" spine items (baseline comparison; default includes them)',
    })
    .example('$0 --list -s "harbor example"', "show matching books")
    .example("$0 -r private", "align every book and keep the results")
    .example('$0 -s "harbor example"', "align a few books, keep nothing")
    .example("$0 --compare 6,4 6,4,3:60", "what a third step adds to two")
    .example("$0 --chance", "chance rate of each step, by size of gap")
    .conflicts("compare", "chance")
    .strict()
    .help()
    .parse();

  const search = argv.search ?? "";
  const lists = config.roots
    .filter((r) => argv.root === "all" || r.name === argv.root)
    .map((root) => listBooks(root, search));
  const align: AlignOptions = {
    includeNonLinearSpineItems: !argv.excludeNonlinear,
  };
  // Typed as one string by yargs, but `nargs: 2` gives a list.
  const compare = argv.compare as unknown as [string, string] | undefined;
  const compared = compare?.map(parseSteps);

  for (const list of lists) {
    if (argv.list) {
      printList(list);
      continue;
    }
    printRoot(list);
    const { books } = list;
    // With folders missed, a full run still has to say no.
    if (books.length === 0 && list.unreadableFolders === 0) continue;
    if (compared) {
      const [before, after] = compared;
      await compareSteps(books, { ...align, before: before!, after: after! });
    } else if (argv.chance !== undefined) {
      const steps = parseSteps(argv.chance || "shipped");
      await showChance(books, { ...align, steps });
    } else if (search.trim() !== "" || argv.excludeNonlinear) {
      await alignSome(books, align);
    } else {
      await alignAll(list);
    }
  }
}

async function alignAll(list: RootBooks): Promise<void> {
  const { name } = list.root;
  const path = resultsPath(config.repoRoot, name);
  const started = performance.now();
  const results = await runAllBooks(name, list, path, { onBook: printBook });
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
  const changes = await compareBooks(books, steps, { onBook: showProgress });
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

async function showChance(
  books: BookFiles[],
  align: AlignOptions & Pick<Required<AlignOptions>, "steps">,
): Promise<void> {
  const started = performance.now();
  const measured = await measureChance(books, align, { onBook: showProgress });
  console.log(chanceLines(measured, align.steps).join("\n"));
  const seconds = (performance.now() - started) / 1000;
  console.log(`Took ${seconds.toFixed(0)} s.`);
}

function showProgress({ done, total }: Progress<unknown>): void {
  if (!process.stderr.isTTY) return;
  process.stderr.write(`\r  ${done}/${total}${done === total ? "\n" : ""}`);
}

/** Says which root, how many books, and whether some may be missing. */
function printRoot(list: RootBooks): void {
  console.log(`\n=== ${list.root.name} ===`);
  if (!list.available) {
    console.log("  ! root not found (skipping)");
    return;
  }
  console.log(
    `  ${list.books.length} of ${list.total} books; ` +
      `${list.exclusions.length} can't be aligned (--list says why)`,
  );
  if (list.unreadableFolders > 0) {
    console.log(
      `  ! folders that can't be read: ${list.unreadableFolders}; books may be missing (--list says which)`,
    );
  }
}

function printList(list: RootBooks): void {
  const { root, books } = list;
  console.log(`\n=== ${root.name} ===`);
  console.log(`  corpora:        ${root.corporaDir}`);
  console.log(`  transcriptions: ${root.transcriptionsDir}`);
  if (!list.available) {
    console.log("  ! root not found (skipping)");
    return;
  }
  const filtered = list.total - books.length;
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
