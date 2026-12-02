import { expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunConfig } from "../runners.ts";
import { createBookRunner } from "./book-runner.ts";

test("queued jobs use the catalog output directory and full-book Whisper defaults", async () => {
  const configs: RunConfig[] = [];
  const run = createBookRunner("/work", async (config) => {
    configs.push(config);
    return { tasks: [], outputPath: "/vtts/First.vtt" };
  });
  await run(
    { audioPath: "/audio/First.m4b", transcriptPath: "/vtts/First.vtt" },
    () => {},
  );
  expect(configs).toMatchObject([
    {
      input: "/audio/First.m4b",
      outputDir: "/vtts",
      threads: 6,
      durationSec: 0,
      segmentSec: 0,
      modelShortName: "tiny.en",
      wordTimestamps: false,
      dryRun: false,
      cache: true,
      quiet: true,
    },
  ]);
  expect(configs[0]?.tag).toBeUndefined();
  expect(configs[0]?.runWorkDir).toStartWith("/work/First-");
});

test("the runner reports segment progress from split child output and keeps the terminal free", async () => {
  const root = await mkdtemp(join(tmpdir(), "prosodio-queue-"));
  try {
    const bin = join(root, "bin");
    await mkdir(bin);
    async function command(name: string, script: string) {
      const path = join(bin, name);
      await writeFile(path, "#!/bin/sh\n" + script);
      await chmod(path, 0o755);
    }
    await command("ffprobe", "echo 10");
    await command(
      "ffmpeg",
      `
      for output do :; done
      touch "$output"
      printf 'size= 1kB ti' >&2
      sleep 0.05
      printf 'me=00:00:02.50\\r' >&2
    `,
    );
    await command(
      "whisper-cli",
      `
      if read -r stolen; then echo "child consumed terminal input" >&2; exit 9; fi
      while [ "$1" != "--output-file" ]; do shift; done
      printf 'WEBVTT\\n\\n00:00:00.000 --> 00:00:01.000\\nHello\\n' > "$2.vtt"
      printf 'progr' >&2
      sleep 0.05
      echo 'child stdout'
      printf 'ess = 62%%' >&2
    `,
    );
    // Separate process gives the adapter real stdin and captures any stray terminal output.
    const result = Bun.spawnSync(
      [
        process.execPath,
        "-e",
        `
      import { createBookRunner } from "./book-runner.ts";
      import { runWhisper } from "../runners.ts";
      const root = process.argv[1];
      const run = createBookRunner(root + "/work", (config, deps) =>
        runWhisper({ ...config, cache: false, segmentSec: 5 }, deps));
      const updates = [];
      await run({ audioPath: root + "/Book.m4b", transcriptPath: root + "/vtt/Book.vtt" },
        progress => updates.push(progress));
      console.log(JSON.stringify(updates));
    `,
        root,
      ],
      {
        cwd: import.meta.dir,
        env: { ...process.env, PATH: bin + ":" + process.env.PATH },
        stdin: Buffer.from("keyboard input\n"),
      },
    );
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
    const progress = JSON.parse(result.stdout.toString());
    expect(progress[0]).toEqual({ phase: "Probing" });
    expect(progress).toContainEqual({
      phase: "Converting",
      segment: 1,
      segments: 2,
      percent: 50,
    });
    expect(progress).toContainEqual({
      phase: "Transcribing",
      segment: 2,
      segments: 2,
      percent: 62,
    });
    expect(progress.at(-1)).toEqual({ phase: "Publishing" });
    expect(await readFile(join(root, "vtt", "Book.vtt"), "utf8")).toContain(
      "NOTE Provenance",
    );
    const [run] = await readdir(join(root, "work"));
    const prefix = join(root, "work", run!, "Book-seg01-d5s");
    expect(await readFile(prefix + ".stdout.log", "utf8")).toContain(
      "child stdout",
    );
    expect(await readFile(prefix + ".stderr.log", "utf8")).toBe(
      "progress = 62%",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const stage of ["probe", "convert", "whisper", "probe-wav"]) {
  test(`interrupting ${stage} reaps its child, keeps Work and holds later stages`, async () => {
    const root = await mkdtemp(join(tmpdir(), "prosodio-interrupt-"));
    let pid: number | undefined;
    let runner: ReturnType<typeof startRunner> | undefined;
    function startRunner() {
      return Bun.spawn(
        [
          process.execPath,
          "-e",
          `
        import { createBookRunner } from "./book-runner.ts";
        import { runWhisper } from "../runners.ts";
        const root = process.argv[1];
        const abort = new AbortController();
        process.stdin.once("data", () => {
          abort.abort(new Error("interrupted"));
          process.stdin.pause();
        });
        const run = createBookRunner(root + "/work", (config, deps) =>
          runWhisper({ ...config, cache: false }, deps));
        await run({ audioPath: root + "/Book.m4b", transcriptPath: root + "/Book.vtt" }, () => {}, abort.signal);
      `,
          root,
        ],
        {
          cwd: import.meta.dir,
          env: { ...process.env, PATH: root + ":" + process.env.PATH },
          stdin: "pipe",
          stderr: "pipe",
        },
      );
    }
    try {
      const scripts = {
        ffprobe:
          'for input do :; done\ncase "$input" in *.wav) stage=probe-wav;; *) stage=probe;; esac',
        ffmpeg: "stage=convert",
        "whisper-cli": "stage=whisper",
      };
      for (const [tool, setup] of Object.entries(scripts)) {
        await writeFile(
          join(root, tool),
          `#!/bin/sh
${setup}
dir=$(dirname "$0")
echo "$stage" >> "$dir/stages"
if [ "$stage" = "${stage}" ]; then
  echo $$ > "$dir/pid.tmp"
  mv "$dir/pid.tmp" "$dir/pid"
  exec sleep 30
fi
case "$stage" in
  probe*) echo 10;;
  convert) for output do :; done; touch "$output";;
  whisper) while [ "$1" != "--output-file" ]; do shift; done; echo WEBVTT > "$2.vtt";;
esac
`,
          { mode: 0o755 },
        );
      }
      const transcriptPath = join(root, "Book.vtt");
      await writeFile(transcriptPath, "previous transcript");
      runner = startRunner();
      const pidFile = Bun.file(join(root, "pid"));
      for (let i = 0; i < 200 && !(await pidFile.exists()); i++)
        await Bun.sleep(10);
      pid = Number(await readFile(join(root, "pid"), "utf8"));
      expect(pid).toBeGreaterThan(0);
      process.kill(pid, 0);
      runner.stdin.write("abort");
      runner.stdin.end();
      // If cancellation regresses, fail promptly and reap the fixture in finally.
      expect(
        await Promise.race([
          runner.exited,
          Bun.sleep(1500).then(() => "still running"),
        ]),
      ).toBe(1);
      expect(await new Response(runner.stderr).text()).toContain(
        "error: interrupted",
      );
      expect(() => process.kill(pid!, 0)).toThrow();
      pid = undefined;
      const stages = ["probe", "convert", "whisper", "probe-wav"];
      expect(
        (await readFile(join(root, "stages"), "utf8")).trim().split("\n"),
      ).toEqual(stages.slice(0, stages.indexOf(stage) + 1));
      expect(await readFile(transcriptPath, "utf8")).toBe(
        "previous transcript",
      );
      expect(await readdir(join(root, "work"))).toHaveLength(1);
    } finally {
      if (pid) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          /* already exited */
        }
      }
      runner?.kill();
      await runner?.exited;
      await rm(root, { recursive: true, force: true });
    }
  });
}
