import { renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Readers see the previous entry until the complete sibling replaces it. */
export async function publishFile(
  destination: string,
  write: (temporary: string) => Promise<unknown>,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  const temporary = join(
    dirname(destination),
    `.prosodio-${crypto.randomUUID()}.tmp`,
  );
  try {
    await write(temporary);
    signal?.throwIfAborted();
    // Commit in the same turn as the cancellation check.
    renameSync(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
