import { join } from "node:path";

/**
 * Repo-root-anchored paths to the committed Alice fixture triplet and to a much
 * shorter book, for this package's own tests only (the engine takes explicit paths; it never
 * discovers). Consumers own their roots/paths configs.
 */
const REPO_ROOT = join(import.meta.dir, "..", "..", "..");

const ALICE = "Lewis Carroll - Alices Adventures in Wonderland";

const RABBITS = "Beatrix Potter - Fixture Rabbits";
const RABBIT = `${RABBITS} 01 - The Tale of Peter Rabbit`;

export const fixturePaths = {
  aliceVtt: join(REPO_ROOT, "fixtures", "transcriptions", `${ALICE}.vtt`),
  aliceEpub: join(REPO_ROOT, "fixtures", "audiobooks", ALICE, `${ALICE}.epub`),
  rabbitVtt: join(REPO_ROOT, "fixtures", "transcriptions", `${RABBIT}.vtt`),
  rabbitEpub: join(
    REPO_ROOT,
    "fixtures",
    "audiobooks",
    RABBITS,
    RABBIT,
    `${RABBIT}.epub`,
  ),
};

/** Bytes of the committed Alice EPUB fixture, for engine calls that take bytes. */
export async function aliceEpubBytes(): Promise<ArrayBuffer> {
  return Bun.file(fixturePaths.aliceEpub).arrayBuffer();
}
