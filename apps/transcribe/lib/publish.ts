import { rename, rm } from "node:fs/promises";

/**
 * Write `dest` so that readers see either its previous content or the complete
 * new content, never a partial file.
 *
 * `write` fills a sibling temporary file, which is then renamed over `dest`.
 * The rename is atomic because both names share a folder. If `write` throws,
 * the temporary file is removed and `dest` is untouched. If the process dies
 * mid-write, only a `.partial-` file is left, which no lookup uses. This does
 * not cover a power cut, which would need fsync.
 */
export async function writeAtomically(
  dest: string,
  write: (tmp: string) => Promise<unknown>,
): Promise<void> {
  const tmp = `${dest}.partial-${crypto.randomUUID().slice(0, 8)}`;
  try {
    await write(tmp);
    await rename(tmp, dest);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}
