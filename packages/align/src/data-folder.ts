import { join } from "node:path";

/** Where the CLI and the lab keep results and draws; private like the books. */
export function alignDataFolder(repoRoot: string): string {
  return join(repoRoot, "data", "align");
}
