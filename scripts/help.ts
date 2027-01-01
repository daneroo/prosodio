/** `bun run help`: which command to use, and when. */

import manifest from "../package.json";

const groups = Object.entries(manifest["scripts-help"]);
const names = groups.flatMap(([, lines]) => Object.keys(lines));
const indent = Math.max(...names.map((name) => name.length)) + 4;
const textWidth = Math.min(process.stdout.columns || 80, 80) - indent;

console.log("bun run …");
for (const [group, lines] of groups) {
  console.log(`\n${group}`);
  for (const [script, when] of Object.entries(lines)) {
    const text = Bun.wrapAnsi(when, textWidth).split("\n");
    console.log(
      `  ${script}`.padEnd(indent) + text.join(`\n${" ".repeat(indent)}`),
    );
  }
}
