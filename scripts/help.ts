/** `bun run help`: which command to use, and when. */

import manifest from "../package.json";

const groups = Object.entries(manifest["scripts-help"]);
const width = Math.max(
  ...groups.flatMap(([, lines]) => Object.keys(lines).map((s) => s.length)),
);

for (const [group, lines] of groups) {
  console.log(`\n${group}`);
  for (const [script, when] of Object.entries(lines)) {
    console.log(`  bun run ${script.padEnd(width)}  ${when}`);
  }
}
