import { afterAll, expect, test } from "bun:test";
import process from "node:process";
import {
  createConsoleMonitor,
  runTask,
  type TaskConfig,
  type TaskEvent,
} from "./task.ts";

import { join } from "node:path";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { config } from "./config.ts";

// Committed public fixtures (scripts/fetch-and-check-fixtures.ts).
const FIXTURES_DIR = join(config.fixturesDir, "audio");
const WORK_DIR = join(config.workDir, "unit-test-task");

// Ensure work dir exists
mkdirSync(WORK_DIR, { recursive: true });

// Test fixture: jfk.m4b (11 seconds of audio)
const JFK_M4B = join(FIXTURES_DIR, "jfk.m4b");

test("runTask - M4B to WAV conversion emits events", async () => {
  const events: TaskEvent[] = [];
  const monitor = {
    onEvent(event: TaskEvent) {
      events.push({ ...event });
    },
  };

  const stdoutLogPath = join(WORK_DIR, "jfk_test.stdout.log");
  const stderrLogPath = join(WORK_DIR, "jfk_test.stderr.log");
  const wavPath = join(WORK_DIR, "jfk_test.wav");

  // Note: No filter needed - all lines are emitted, monitor decides what to parse
  const config: TaskConfig = {
    label: "to-wav",
    command: "ffmpeg",
    args: [
      "-y",
      "-hide_banner",
      "-loglevel",
      "info",
      "-i",
      JFK_M4B,
      "-vn",
      "-acodec",
      "pcm_s16le",
      "-ar",
      "16000",
      "-ac",
      "1",
      wavPath,
    ],
    stdoutLogPath,
    stderrLogPath,
    monitor,
  };

  const result = await runTask(config);

  // Check result
  expect(result.code).toBe(0);

  // Check lifecycle events
  const startEvents = events.filter((e) => e.type === "start");
  const doneEvents = events.filter((e) => e.type === "done");
  const lineEvents = events.filter((e) => e.type === "line");

  expect(startEvents.length).toBe(1);
  expect(startEvents[0]!.label).toBe("to-wav");

  expect(doneEvents.length).toBe(1);
  expect(doneEvents[0]!.result?.code).toBe(0);

  // Should have at least one progress line
  expect(lineEvents.length >= 1).toBe(true);
  expect(lineEvents[0]!.stream).toBe("stderr");
});

test("runTask - non-zero exit fails fast", async () => {
  const events: TaskEvent[] = [];
  const monitor = {
    onEvent(event: TaskEvent) {
      events.push({ ...event });
    },
  };

  const stdoutLogPath = join(WORK_DIR, "fail.stdout.log");
  const stderrLogPath = join(WORK_DIR, "fail.stderr.log");

  const config: TaskConfig = {
    label: "intentional-fail",
    command: "bun",
    args: ["-e", "process.exit(7)"],
    stdoutLogPath,
    stderrLogPath,
    monitor,
  };

  await expect(runTask(config)).rejects.toThrow("exit code 7");

  const doneEvents = events.filter((e) => e.type === "done");
  expect(doneEvents.length).toBe(1);
  expect(doneEvents[0]!.result?.code).toBe(7);
});

test("runTask - a child killed by a signal fails", async () => {
  const events: TaskEvent[] = [];
  const config: TaskConfig = {
    label: "killed",
    command: "sh",
    args: ["-c", "kill -TERM $$"],
    stdoutLogPath: join(WORK_DIR, "killed_test.stdout.log"),
    stderrLogPath: join(WORK_DIR, "killed_test.stderr.log"),
    monitor: { onEvent: (event) => void events.push(event) },
  };

  await expect(runTask(config)).rejects.toThrow("killed by SIGTERM");
  expect(events.find((e) => e.type === "done")?.result?.code).toBe(-1);
});

test("runTask - aborting kills the child and rejects", async () => {
  const pidPath = join(WORK_DIR, "abort_test.pid");
  const controller = new AbortController();
  const config: TaskConfig = {
    label: "abort",
    command: "sh",
    args: ["-c", `echo $$ > "${pidPath}"; exec sleep 10`],
    stdoutLogPath: join(WORK_DIR, "abort_test.stdout.log"),
    stderrLogPath: join(WORK_DIR, "abort_test.stderr.log"),
    monitor: { onEvent() {} },
    signal: controller.signal,
  };

  const running = runTask(config);
  while (!existsSync(pidPath)) await Bun.sleep(10);
  const pid = Number(await Bun.file(pidPath).text());
  controller.abort();

  await expect(running).rejects.toMatchObject({ name: "AbortError" });
  // Signal 0 only checks that the process exists.
  while (isRunning(pid)) await Bun.sleep(10);
}, 2000);

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("runTask - children cannot read the terminal", async () => {
  const lines: string[] = [];
  const config: TaskConfig = {
    label: "stdin",
    command: "sh",
    args: ["-c", 'if read x; then echo "read:$x"; else echo eof; fi'],
    stdoutLogPath: join(WORK_DIR, "stdin_test.stdout.log"),
    stderrLogPath: join(WORK_DIR, "stdin_test.stderr.log"),
    monitor: {
      onEvent(event: TaskEvent) {
        if (event.type === "line" && event.stream === "stdout")
          lines.push(event.line!);
      },
    },
  };

  await runTask(config);

  expect(lines).toEqual(["eof"]);
}, 2000);

// Cleanup artifacts
afterAll(() => {
  if (existsSync(WORK_DIR)) {
    rmSync(WORK_DIR, { recursive: true });
  }
});

test("createConsoleMonitor - handles lifecycle", () => {
  const originalWrite = process.stderr.write;
  const outputs: string[] = [];

  // Mock stderr.write to capture output instead of printing it
  process.stderr.write = (data: string) => {
    outputs.push(data);
    return true;
  };

  try {
    // Create a mock ProgressReporter that captures updates
    const mockReporter = {
      update: (taskLabel: string, status: string) => {
        outputs.push(`[task=${taskLabel}] : ${status}`);
      },
      finish: () => {
        outputs.push("finished");
      },
    };
    const monitor = createConsoleMonitor(mockReporter);

    // Should not throw and should write to our mock
    monitor.onEvent({ type: "start", label: "task1" });
    monitor.onEvent({ type: "line", stream: "stderr", line: "progress 50%" });
    monitor.onEvent({ type: "done", result: { code: 0, elapsedMs: 1000 } });

    expect(outputs.length > 0).toBe(true);
    expect(outputs.some((o) => o.includes("task1"))).toBe(true);
    expect(outputs.some((o) => o.includes("progress 50%"))).toBe(true);
  } finally {
    process.stderr.write = originalWrite;
  }
});
