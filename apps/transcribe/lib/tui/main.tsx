/** @jsxImportSource @opentui/react */
/**
 * Entry of `transcribe.ts --tui`: the real dependencies, the alternate
 * screen, and process exit once the screen quits.
 */

import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";

import { createDeps } from "./deps.ts";
import { Screen } from "./screen.tsx";

export async function runTui(): Promise<void> {
  const deps = createDeps();
  const renderer = await createCliRenderer({
    // The screen handles Ctrl+C itself (it must not kill a running book).
    exitOnCtrlC: false,
    screenMode: "alternate-screen",
    onDestroy: () => void renderer.closed.then(() => process.exit(0)),
  });
  createRoot(renderer).render(<Screen deps={deps} />);
}
