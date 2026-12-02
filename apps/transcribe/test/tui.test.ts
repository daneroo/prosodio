import { expect, test } from "bun:test";
import { config } from "../lib/config.ts";
import { existsSync, readdirSync } from "node:fs";

function listWork() {
  return existsSync(config.workDir) ? readdirSync(config.workDir).sort() : [];
}

function run(...args: string[]) {
  return Bun.spawnSync({
    cmd: [process.execPath, "run", "transcribe.ts", ...args],
    cwd: new URL("..", import.meta.url).pathname,
    stdin: "ignore",
  });
}

test("transcribe advertises an exclusive --tui mode", () => {
  const help = run("--help");
  expect(help.exitCode).toBe(0);
  expect(help.stdout.toString()).toContain("--tui");

  const workBefore = listWork();
  for (const args of [
    ["--tui", "--help"],
    ["-h", "--tui"],
    ["--tui", "--input", "book.m4b", "--dry-run"],
    ["--tui", "--tui"],
    ["--tui=true"],
  ]) {
    const result = run(...args);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("--tui must be used by itself");
  }
  expect(listWork()).toEqual(workBefore);
});

test("standalone --tui routes to the terminal interface without an input", () => {
  const result = run("--tui");
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString()).toContain(
    "The transcription TUI requires an interactive terminal",
  );
});
