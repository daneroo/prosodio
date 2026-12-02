import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStorage } from "./storage.ts";

test("storage previews Cache files and Work runs and deletes only selected scopes", async () => {
  const root = await mkdtemp(join(tmpdir(), "prosodio-storage-"));
  try {
    const cacheDir = join(root, "cache");
    const workDir = join(root, "work");
    const audio = join(root, "Book.m4b");
    const final = join(root, "Book.vtt");
    const failed = join(workDir, "failed");
    const old = join(workDir, "old");
    await Promise.all(
      [
        join(cacheDir, "wav"),
        join(cacheDir, "vtt"),
        failed,
        join(old, "nested"),
      ].map((path) => mkdir(path, { recursive: true })),
    );
    await Promise.all([
      writeFile(audio, "source"),
      writeFile(final, "final"),
      writeFile(join(cacheDir, "wav", "Book.wav"), "wav"),
      writeFile(join(cacheDir, "vtt", "Book.vtt"), "segment"),
      writeFile(join(cacheDir, "vtt", "notes.txt"), "outside Cache scope"),
      writeFile(join(failed, "stderr.log"), "failed"),
      writeFile(join(old, "nested", "runconfig.json"), "{}"),
      symlink(root, join(workDir, "outside")),
      symlink(final, join(failed, "linked.vtt")),
    ]);

    const storage = createStorage({ cacheDir, workDir });
    expect(await storage.preview()).toEqual({
      cache: { count: 2, bytes: 10 },
      work: { count: 2, bytes: 8 },
    });
    await storage.clean({ cache: true, work: false });
    expect(await readFile(join(failed, "stderr.log"), "utf8")).toBe("failed");
    expect(await readdir(join(cacheDir, "vtt"))).toEqual(["notes.txt"]);
    await writeFile(join(cacheDir, "wav", "New.wav"), "wav");
    await storage.clean({ cache: false, work: true });
    expect(await storage.preview()).toEqual({
      cache: { count: 1, bytes: 3 },
      work: { count: 0, bytes: 0 },
    });
    expect(await readdir(workDir)).toEqual(["outside"]);
    expect(await readFile(audio, "utf8")).toBe("source");
    expect(await readFile(final, "utf8")).toBe("final");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cleanup preserves configured roots inside scratch, including symlink aliases", async () => {
  const root = await mkdtemp(join(tmpdir(), "prosodio-storage-overlap-"));
  try {
    const cacheDir = join(root, "cache");
    const workDir = join(root, "work");
    const run = join(workDir, "run");
    const library = join(run, "library");
    const vttDir = join(cacheDir, "vtt");
    const transcriptAlias = join(root, "transcripts");
    await mkdir(library, { recursive: true });
    await mkdir(vttDir, { recursive: true });
    await symlink(vttDir, transcriptAlias);
    const audio = join(library, "Book.m4b");
    const transcript = join(vttDir, "Book.vtt");
    await writeFile(audio, "source");
    await writeFile(transcript, "final");

    const storage = createStorage({
      cacheDir,
      workDir,
      protectedRoots: [library, transcriptAlias],
    });
    await expect(storage.clean({ cache: true, work: false })).rejects.toThrow(
      "overlaps",
    );
    await expect(storage.clean({ cache: false, work: true })).rejects.toThrow(
      "overlaps",
    );
    await expect(storage.cleanRun(run)).rejects.toThrow("overlaps");
    expect(await readFile(audio, "utf8")).toBe("source");
    expect(await readFile(transcript, "utf8")).toBe("final");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
