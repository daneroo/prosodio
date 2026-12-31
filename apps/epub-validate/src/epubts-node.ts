// Each book is opened in its own subprocess, which the parent can kill: a DOM
// parser stuck in a loop blocks the event loop, so no timer in the same process
// could interrupt it.
//
// epub.ts parses with LinkeDOM by default. LinkeDOM has no XML namespaces, so
// some valid books fail to open: those with <opf:metadata> inside an unprefixed
// <package>. When LinkeDOM fails for any reason, the book is tried once more
// with jsdom. The domParser that worked is recorded, so the report shows it.

import { buildParserOutput } from "./adapter.ts";
import type { ParserOutput } from "./schema.ts";

const WORKER = `${import.meta.dir}/epubts-node-worker.ts`;
// Read at call time (not module load) so tests can inject a short timeout.
const openTimeoutMs = () =>
  Number(process.env["NODE_OPEN_TIMEOUT_MS"]) || 5_000;

// Read the epub.ts library version once at module load; passed to workers as an
// arg so each subprocess does not repeat the resolution.
const PARSER_VERSION = await (async () => {
  try {
    const pkgPath = Bun.resolveSync(
      "@likecoin/epub-ts/package.json",
      import.meta.dir,
    );
    return ((await Bun.file(pkgPath).json()) as { version: string }).version;
  } catch {
    return "unknown";
  }
})();

type DomParser = "linkedom" | "jsdom";

interface WorkerSuccess {
  ok: true;
  parserVersion: string;
  domParser: DomParser;
  metadata: {
    title: string | null;
    creator: string | null;
    date: string | null;
  };
  spine: { href: string; linear: boolean }[];
  manifest: { id: string; href: string; mediaType: string | null }[];
  spineHashes: { href: string; sha256: string }[];
  toc: { label: string; href: string | null; subitems: unknown[] }[];
}
interface WorkerFailure {
  ok: false;
  category: string;
  message: string;
}
type WorkerResult = WorkerSuccess | WorkerFailure;

async function runWorker(
  absolutePath: string,
  domParser: DomParser,
): Promise<{ timedOut: boolean; output: string }> {
  const proc = Bun.spawn(
    ["bun", "run", WORKER, absolutePath, domParser, PARSER_VERSION],
    {
      stdout: "pipe",
      stderr: "ignore",
    },
  );
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    proc.kill(9);
  }, openTimeoutMs());
  let output: string;
  try {
    output = await new Response(proc.stdout).text();
    await proc.exited;
  } finally {
    clearTimeout(timer);
  }
  return { timedOut, output };
}

function parseWorkerOutput(output: string): WorkerResult {
  try {
    return JSON.parse(output) as WorkerResult;
  } catch {
    return {
      ok: false,
      category: "WorkerError",
      message: "worker produced no parsable result",
    };
  }
}

function toParserOutput(result: WorkerResult): ParserOutput {
  if (result.ok) {
    return buildParserOutput("epubts-node", {
      openStatus: "opened",
      parserVersion: result.parserVersion,
      domParser: result.domParser,
      metadata: result.metadata,
      spine: result.spine,
      manifest: result.manifest,
      spineHashes: result.spineHashes,
      toc: result.toc,
    });
  }
  return buildParserOutput("epubts-node", {
    openStatus: "open-failed",
    parserVersion: PARSER_VERSION,
    openFailure: { category: result.category, message: result.message },
  });
}

export async function openNode(absolutePath: string): Promise<ParserOutput> {
  const first = await tryOpen(absolutePath, "linkedom");
  if (first.ok) return toParserOutput(first);

  const retry = await tryOpen(absolutePath, "jsdom");
  if (retry.ok) return toParserOutput(retry);
  return toParserOutput({
    ...retry,
    message: `linkedom: ${first.message}; jsdom: ${retry.message}`,
  });
}

async function tryOpen(
  absolutePath: string,
  domParser: DomParser,
): Promise<WorkerResult> {
  const { timedOut, output } = await runWorker(absolutePath, domParser);
  if (!timedOut) return parseWorkerOutput(output);
  return {
    ok: false,
    category: "Timeout",
    message: `exceeded ${openTimeoutMs()}ms`,
  };
}
