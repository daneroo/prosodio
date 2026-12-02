import { lstat, readdir, realpath, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export interface StorageScopes {
  cache: boolean;
  work: boolean;
}

interface Usage {
  count: number;
  bytes: number;
}

export interface StoragePreview {
  cache: Usage;
  work: Usage;
}

export function createStorage({
  cacheDir,
  workDir,
  protectedRoots = [],
}: {
  cacheDir: string;
  workDir: string;
  protectedRoots?: readonly string[];
}) {
  async function cacheFiles() {
    const paths: string[] = [];
    if (!(await statIfPresent(cacheDir))?.isDirectory()) return paths;
    for (const kind of ["wav", "vtt"]) {
      const dir = join(cacheDir, kind);
      for (const entry of await entries(dir)) {
        if (entry.isFile() && entry.name.endsWith(`.${kind}`)) {
          paths.push(join(dir, entry.name));
        }
      }
    }
    return paths;
  }

  async function workRuns() {
    return (await entries(workDir))
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(workDir, entry.name));
  }

  async function cleanRun(path: string) {
    if (dirname(resolve(path)) !== resolve(workDir)) {
      throw new Error(`Work run is outside the Work directory: ${path}`);
    }
    if (!(await statIfPresent(workDir))?.isDirectory()) return;
    const info = await statIfPresent(path);
    if (!info) return;
    if (!info.isDirectory())
      throw new Error(`Work run is not a directory: ${path}`);
    await verifyScratchRoot(path);
    await rm(path, { recursive: true, force: true });
  }

  return {
    async preview(): Promise<StoragePreview> {
      const [cache, work] = await Promise.all([
        cacheFiles().then(usage),
        workRuns().then(usage),
      ]);
      return { cache, work };
    },
    async clean(scopes: StorageScopes) {
      if (scopes.cache) await verifyScratchRoot(cacheDir);
      if (scopes.work) await verifyScratchRoot(workDir);
      if (scopes.cache) {
        for (const path of await cacheFiles()) await rm(path, { force: true });
      }
      if (scopes.work) {
        for (const path of await workRuns()) await cleanRun(path);
      }
    },
    cleanRun,
  };

  async function verifyScratchRoot(path: string) {
    const scratch = await canonicalPath(path);
    for (const protectedPath of protectedRoots) {
      const root = await canonicalPath(protectedPath);
      if (containsPath(scratch, root) || containsPath(root, scratch)) {
        throw new Error(
          `Cleanup path ${path} overlaps the configured library or transcript directory ${protectedPath}`,
        );
      }
    }
  }
}

async function canonicalPath(path: string): Promise<string> {
  let canonical: string;
  try {
    canonical = await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    canonical = resolve(path);
  }
  return process.platform === "darwin"
    ? canonical.normalize("NFC").toLowerCase()
    : canonical;
}

function containsPath(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function entries(path: string) {
  return (await statIfPresent(path))?.isDirectory()
    ? readdir(path, { withFileTypes: true })
    : [];
}

async function bytesAt(path: string): Promise<number> {
  const info = await statIfPresent(path);
  if (info?.isFile()) return info.size;
  if (!info?.isDirectory()) return 0;
  let bytes = 0;
  for (const entry of await readdir(path)) {
    bytes += await bytesAt(join(path, entry));
  }
  return bytes;
}

async function usage(paths: string[]): Promise<Usage> {
  let bytes = 0;
  for (const path of paths) bytes += await bytesAt(path);
  return { count: paths.length, bytes };
}
