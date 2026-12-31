/**
 * Proves the tools behind `bun run ci` still catch what they should, using our
 * own config files. The bad samples are piped in, so no bad file is ever
 * written in the repo. What each tool is for: docs/tooling.md.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");

const LONG = "one two three four five six seven eight nine ten eleven twelve";

describe("oxfmt fixes a badly formatted file", () => {
  const samples: Array<{ file: string; bad: string; good: string }> = [
    {
      file: "sample.md",
      bad: `# Title\n*  ${LONG} thirteen fourteen fifteen\n\n|a|long name|\n|-|-|\n|1|2|\n`,
      good: `# Title\n\n- ${LONG} thirteen\n  fourteen fifteen\n\n| a   | long name |\n| --- | --------- |\n| 1   | 2         |\n`,
    },
    {
      file: "sample.ts",
      bad: "const a   = {b:'c'}\n",
      good: 'const a = { b: "c" };\n',
    },
    {
      file: "sample.tsx",
      bad: "const a = <p   id='x'>hi</p>\n",
      good: 'const a = <p id="x">hi</p>;\n',
    },
    {
      file: "sample.json",
      bad: '{"a":1,   "b":[1,2]}\n',
      good: '{ "a": 1, "b": [1, 2] }\n',
    },
    { file: "sample.yaml", bad: "a:   1\n", good: "a: 1\n" },
    {
      file: "sample.css",
      bad: "a{color:red}\n",
      good: "a {\n  color: red;\n}\n",
    },
  ];

  test.each(samples)("$file", async ({ file, bad, good }) => {
    expect((await format(file, bad)).stdout).toBe(good);
    // Formatting what it just formatted changes nothing.
    expect((await format(file, good)).stdout).toBe(good);
  });
});

test("oxfmt sorts imports, below an opening comment, but not one with no name", async () => {
  const sorted = 'import { a } from "a";\nimport { b } from "b";\n\na(b);\n';
  const unsorted = 'import { b } from "b";\nimport { a } from "a";\n\na(b);\n';
  expect((await format("sample.ts", unsorted)).stdout).toBe(sorted);

  const opening = "/** What this file is for. */\n\n";
  expect((await format("sample.ts", opening + unsorted)).stdout).toBe(
    opening + sorted,
  );

  const effects = 'import "./z";\nimport "./a";\n';
  expect((await format("sample.ts", effects)).stdout).toBe(effects);
});

test("every opening comment has a blank line before the first import", async () => {
  // Without it, sorting the imports can carry the comment down with one.
  const listed = await run(["git", "ls-files", "*.ts", "*.tsx"], "");
  const files = listed.stdout.split("\n").filter((file) => file !== "");
  const glued = await Promise.all(
    files.map(async (file) => {
      const source = await Bun.file(join(ROOT, file)).text();
      return /^(?:#!.*\n)?(?:\/\*[\s\S]*?\*\/\n|(?:\/\/.*\n)+)import\b/.test(
        source,
      );
    }),
  );
  expect(files.filter((_, i) => glued[i])).toEqual([]);
});

describe("oxfmt leaves alone", () => {
  const paths = [
    "fixtures/audiobooks/sample.json",
    ".agents/skills/sample/SKILL.md",
    "apps/bookplayer/src/routeTree.gen.ts",
  ];

  test.each(paths)("%s", async (path) => {
    const bad = path.endsWith(".ts") ? "const a   = 1\n" : '{"a":1,   "b":2}\n';
    expect((await format(path, bad)).stdout).toBe(bad);
  });
});

describe("markdownlint reports", () => {
  const samples: Array<{ name: string; rule: string; bad: string }> = [
    { name: "a second # heading", rule: "MD025", bad: "# A\n\n# B\n" },
    {
      name: "a code block with no language",
      rule: "MD040",
      bad: "# A\n\n```\nx\n```\n",
    },
    {
      name: "a bare URL",
      rule: "MD034",
      bad: "# A\n\nhttps://example.com\n",
    },
  ];

  test.each(samples)("$name", async ({ rule, bad }) => {
    const result = await run(["markdownlint-cli2", "-"], bad);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain(rule);
  });

  test("nothing in a good file", async () => {
    const good = "# A\n\n```sh\nx\n```\n";
    expect((await run(["markdownlint-cli2", "-"], good)).exitCode).toBe(0);
  });
});

describe("oxlint reports", () => {
  // Rules that use the types need a real file and its own tsconfig.
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "prosodio-tooling-"));
    await Bun.write(join(dir, "tsconfig.json"), '{ "include": ["*.tsx"] }');
  });
  afterAll(() => rm(dir, { recursive: true }));

  const samples: Array<{ name: string; rule: string; bad: string }> = [
    {
      name: "an unused variable",
      rule: "no-unused-vars",
      bad: "const unused = 1;\nexport {};\n",
    },
    {
      name: "a React hook inside an if",
      rule: "rules-of-hooks",
      bad: `import { useState } from "react";
export function Bad({ on }: { on: boolean }) {
  if (on) return useState(0)[0];
  return null;
}
`,
    },
    {
      name: "a missing effect dependency",
      rule: "exhaustive-deps",
      bad: `import { useEffect } from "react";
export function Bad({ id }: { id: string }) {
  useEffect(() => console.log(id), []);
  return null;
}
`,
    },
    {
      name: "a forgotten await",
      rule: "no-floating-promises",
      bad: "async function go(): Promise<void> {}\nexport function bad() {\n  go();\n}\n",
    },
  ];

  test.each(samples)("$name", async ({ rule, bad }) => {
    const file = join(dir, `${rule}.tsx`);
    await Bun.write(file, bad);
    const result = await lint(file);
    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toContain(rule);
  });

  test("nothing in a good file", async () => {
    const file = join(dir, "good.tsx");
    await Bun.write(file, "export const a = 1;\n");
    expect((await lint(file)).exitCode).toBe(0);
  });
});

test("vendored skills are not linted", async () => {
  const code = await run(
    [
      "oxlint",
      "--no-error-on-unmatched-pattern",
      "-f",
      "json",
      ".agents",
      ".claude",
    ],
    "",
  );
  expect(code.stdout).toMatch(/"number_of_files":\s*0,/);

  const globs = [".agents/**/*.md", ".claude/**/*.md"];
  const markdown = await run(["markdownlint-cli2", ...globs], "");
  expect(markdown.stdout).toContain("Linting: 0 file");
});

function lint(file: string) {
  return run(["oxlint", "-c", ".oxlintrc.json", "-f", "unix", file], "");
}

function format(file: string, contents: string) {
  return run(["oxfmt", "--stdin-filepath", file], contents);
}

/** Runs a tool at the root, as `bun run ci` does: the repo's own, or git. */
async function run([tool, ...args]: [string, ...Array<string>], stdin: string) {
  const child = Bun.spawn(
    [tool === "git" ? tool : join(ROOT, "node_modules", ".bin", tool), ...args],
    {
      cwd: ROOT,
      stdin: new Blob([stdin]),
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}
