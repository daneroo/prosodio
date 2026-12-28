import { defineConfig } from "vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // Dev is exposed on the LAN/tailnet (`dev` passes --host) and reached by
  // bare MagicDNS names like `galois`, which Vite's default host check
  // blocks. Any host is accepted for now; this turns off Vite's DNS-rebinding
  // guard, so tighten to a list if the dev server ever leaves trusted networks.
  server: { allowedHosts: true },
  // Bun preset per https://bun.com/docs/guides/ecosystem/tanstack-start.
  // The installed nitro nightly's plugin-arg type only admits its own two
  // fields; the vite UserConfig.nitro augmentation is its config path.
  // The sentry external is scaffold-provided nitro build hygiene.
  // Asset endpoints are nitro handlers (see server/handlers/) so that
  // media-element requests (Sec-Fetch-Dest image/audio) reach them in dev.
  nitro: {
    preset: "bun",
    devServer: { runner: "self" },
    rollupConfig: { external: [/^@sentry\//] },
    plugins: ["./server/plugins/identity-map.ts"],
    handlers: [
      {
        route: "/api/alignment/:bookId",
        handler: "./server/handlers/alignment.ts",
      },
      {
        route: "/api/lab/alignment/:bookId",
        handler: "./server/handlers/lab-alignment.ts",
      },
      {
        route: "/api/lab/alignment-results",
        handler: "./server/handlers/lab-alignment-results.ts",
      },
      {
        route: "/api/lab/alignment-run",
        handler: "./server/handlers/lab-alignment-run.ts",
      },
      { route: "/api/audio/:bookId", handler: "./server/handlers/audio.ts" },
      { route: "/api/cover/:bookId", handler: "./server/handlers/cover.ts" },
      { route: "/api/epub/:bookId", handler: "./server/handlers/epub.ts" },
      {
        route: "/api/locate-sweep",
        handler: "./server/handlers/locate-sweep-index.ts",
      },
      {
        route: "/api/locate-sweep/:bookId",
        handler: "./server/handlers/locate-sweep.ts",
      },
      { route: "/api/dev/memory", handler: "./server/handlers/memory.ts" },
      { route: "/api/vtt/:bookId", handler: "./server/handlers/vtt.ts" },
    ],
  },
  plugins: [nitro(), tailwindcss(), tanstackStart(), viteReact()],
});

export default config;
