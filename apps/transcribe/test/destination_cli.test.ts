/**
 * The command line obeys the destination rules (lib/destination.ts): a refused
 * run exits before anything is transcribed or written. Needs neither ffmpeg
 * nor whisper-cli.
 */

import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "transcribe.ts");

let top: string;
let corpus: { AUDIOBOOKS_ROOT: string; VTT_DIR: string };
let book: string;

beforeAll(() => {
  top = mkdtempSync(join(tmpdir(), "prosodio-destination-cli-"));
  corpus = {
    AUDIOBOOKS_ROOT: join(top, "audiobooks"),
    VTT_DIR: join(top, "transcriptions"),
  };
  book = join(corpus.AUDIOBOOKS_ROOT, "Book", "Book.m4b");
  mkdirSync(join(corpus.AUDIOBOOKS_ROOT, "Book"), { recursive: true });
  mkdirSync(corpus.VTT_DIR);
  writeFileSync(book, "audio");
  writeFileSync(join(corpus.VTT_DIR, "Book.vtt"), "original");
});

afterAll(() => rmSync(top, { recursive: true, force: true }));

test.each([
  ["an existing transcript", [], "--overwrite"],
  ["a partial run", ["--duration", "25m", "--overwrite"], "--duration"],
  ["a tagged run", ["--tag", "trial", "--overwrite"], "--tag"],
])("refuses %s and changes nothing", (_, options, reason) => {
  const run = Bun.spawnSync([process.execPath, CLI, "-i", book, ...options], {
    env: { ...process.env, ...corpus },
  });
  expect(run.exitCode).toBe(1);
  expect(run.stderr.toString()).toContain(reason);
  expect(readdirSync(corpus.VTT_DIR)).toEqual(["Book.vtt"]);
  expect(readFileSync(join(corpus.VTT_DIR, "Book.vtt"), "utf8")).toBe(
    "original",
  );
});
