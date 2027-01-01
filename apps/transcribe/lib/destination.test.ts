import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { chooseDestination, type RunRequest } from "./destination.ts";

// A repo with its fixtures corpus, and a private corpus outside it: each has
// one audiobook with a transcript ("Done") and one without ("New").
let top: string;
let repoRoot: string;
let env: Record<string, string>;
let free: string;

const m4b = (corpora: string, name: string) =>
  join(corpora, "Author - Series", name, `${name}.m4b`);

beforeEach(() => {
  // Real from the start: macOS's temporary folder is behind a symlink.
  top = realpathSync(mkdtempSync(join(tmpdir(), "prosodio-destination-")));
  repoRoot = join(top, "repo");
  env = {
    AUDIOBOOKS_ROOT: join(top, "Reading", "audiobooks"),
    VTT_DIR: join(top, "Reading", "transcriptions"),
  };
  free = join(top, "elsewhere");
  mkdirSync(free);
  for (const [corpora, transcriptions] of [
    [env.AUDIOBOOKS_ROOT!, env.VTT_DIR!],
    [join(repoRoot, "fixtures/audiobooks"), fixturesVtt()],
  ] as const) {
    mkdirSync(transcriptions, { recursive: true });
    for (const name of ["Done", "New"]) {
      mkdirSync(dirname(m4b(corpora, name)), { recursive: true });
      writeFileSync(m4b(corpora, name), "audio");
    }
    writeFileSync(join(transcriptions, "Done.vtt"), "original");
  }
  writeFileSync(join(free, "clip.m4b"), "audio");
});

afterEach(() => rmSync(top, { recursive: true, force: true }));

const fixturesVtt = () => join(repoRoot, "fixtures", "transcriptions");
const privateBook = (name: string) => m4b(env.AUDIOBOOKS_ROOT!, name);
const fixtureBook = (name: string) =>
  m4b(join(repoRoot, "fixtures", "audiobooks"), name);

const choose = (run: Partial<RunRequest> & { input: string }) =>
  chooseDestination(
    { durationSec: 0, overwrite: false, ...run },
    { repoRoot, env },
  );

describe("without -o, the input's corpus is the destination", () => {
  test("a private audiobook", () => {
    const input = privateBook("New");
    expect(choose({ input })).toEqual({ dir: env.VTT_DIR!, input });
  });

  test("a fixtures audiobook", () => {
    const input = fixtureBook("New");
    expect(choose({ input })).toEqual({ dir: fixturesVtt(), input });
  });

  test("an input in no corpus needs -o", () => {
    expect(choose({ input: join(free, "clip.m4b") })).toEqual({
      refused: expect.stringMatching(/not an audiobook of any corpus.*-o/),
    });
  });

  test("a file of the corpus that is no audiobook needs -o", () => {
    const epub = privateBook("New").replace(/m4b$/, "epub");
    writeFileSync(epub, "ebook");
    expect(choose({ input: epub })).toHaveProperty("refused");
  });

  test("a corpus reached through a symlink is still that corpus", () => {
    const link = join(top, "link");
    symlinkSync(env.AUDIOBOOKS_ROOT!, link);
    expect(choose({ input: m4b(link, "New") })).toEqual({
      dir: env.VTT_DIR!,
      input: privateBook("New"),
    });
  });

  test("a link to an audiobook stands for it, under its own name", () => {
    const link = (name: string) => {
      const path = join(free, `link to ${name}.m4b`);
      symlinkSync(privateBook(name), path);
      return path;
    };
    expect(choose({ input: link("New") })).toEqual({
      dir: env.VTT_DIR!,
      input: privateBook("New"),
    });
    expect(choose({ input: link("Done") })).toEqual({
      refused: expect.stringMatching(/Done\.vtt.*--overwrite/),
    });
  });
});

describe("a corpus's transcriptions folder", () => {
  // The same rules, whether the folder is implied or given with -o.
  for (const given of [false, true]) {
    describe(given ? "given with -o" : "implied", () => {
      const into = (run: Partial<RunRequest> & { input: string }) =>
        choose({ ...(given ? { output: env.VTT_DIR! } : {}), ...run });

      test("takes a full, untagged run of a new book", () => {
        const input = privateBook("New");
        expect(into({ input })).toEqual({ dir: env.VTT_DIR!, input });
      });

      test("refuses a partial run", () => {
        expect(into({ input: privateBook("New"), durationSec: 1500 })).toEqual({
          refused: expect.stringMatching(/--duration.*-o/),
        });
      });

      test("refuses a tagged run", () => {
        expect(into({ input: privateBook("New"), tag: "trial" })).toEqual({
          refused: expect.stringMatching(/--tag.*-o/),
        });
      });

      test("refuses to replace a transcript, unless told to overwrite", () => {
        const input = privateBook("Done");
        expect(into({ input })).toEqual({
          refused: expect.stringContaining("--overwrite"),
        });
        expect(into({ input, overwrite: true })).toEqual({
          dir: env.VTT_DIR!,
          input,
        });
      });

      test("--overwrite lifts no other rule", () => {
        const input = privateBook("Done");
        for (const run of [{ durationSec: 1500 }, { tag: "trial" }])
          expect(into({ input, overwrite: true, ...run })).toHaveProperty(
            "refused",
          );
      });
    });
  }

  test("refuses an input that is not one of its audiobooks", () => {
    for (const input of [join(free, "clip.m4b"), fixtureBook("New")])
      expect(choose({ input, output: env.VTT_DIR! })).toEqual({
        refused: expect.stringMatching(/not an audiobook of the private/),
      });
  });

  test("is recognised however -o spells it", () => {
    const link = join(top, "link");
    symlinkSync(env.VTT_DIR!, link);
    for (const output of [link, `${env.VTT_DIR!}/`, `${free}/../link`])
      expect(choose({ input: privateBook("Done"), output })).toHaveProperty(
        "refused",
      );
  });

  test("takes nothing in a subfolder, even one not made yet: it is flat", () => {
    expect(
      choose({
        input: privateBook("New"),
        output: join(env.VTT_DIR!, "not", "yet"),
      }),
    ).toEqual({ refused: expect.stringContaining("no subfolders") });
  });

  test("is refused when it is missing, naming the folder", () => {
    rmSync(env.VTT_DIR!, { recursive: true });
    expect(choose({ input: privateBook("New") })).toEqual({
      refused: expect.stringMatching(/transcriptions.*does not exist/),
    });
  });

  test("choosing changes no file", () => {
    choose({ input: privateBook("Done") });
    choose({ input: privateBook("Done"), overwrite: true });
    expect(readFileSync(join(env.VTT_DIR!, "Done.vtt"), "utf8")).toBe(
      "original",
    );
  });
});

describe("any other folder is free", () => {
  test("partial, tagged, from anywhere, over an existing file", () => {
    writeFileSync(join(free, "Done.vtt"), "earlier run");
    for (const run of [
      { input: privateBook("Done") },
      { input: privateBook("New"), durationSec: 1500 },
      { input: fixtureBook("New"), tag: "trial" },
      { input: join(free, "clip.m4b") },
    ])
      expect(choose({ ...run, output: free })).toEqual({
        dir: free,
        input: run.input,
      });
  });

  test("it may not exist yet, and the private drive may be missing", () => {
    rmSync(join(top, "Reading"), { recursive: true });
    const output = join(free, "new");
    const input = join(free, "clip.m4b");
    expect(choose({ input, output })).toEqual({ dir: output, input });
  });

  test("a folder whose name only starts like a corpus's is free", () => {
    const output = `${env.VTT_DIR!}-trials`;
    const input = privateBook("New");
    expect(choose({ input, tag: "t", output })).toEqual({ dir: output, input });
  });

  test("the folder written to is the folder checked, even past a link", () => {
    // Followed by the system, this would lead into the corpus.
    symlinkSync(env.AUDIOBOOKS_ROOT!, join(free, "link"));
    const input = privateBook("New");
    const output = `${free}/link/../transcriptions`;
    expect(choose({ input, tag: "t", output })).toEqual({
      dir: join(free, "transcriptions"),
      input,
    });
  });
});
