import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { config } from "./config.ts";
import { openNode } from "./epubts-node.ts";

// Under LinkeDOM, epub.ts before 0.6.9 cut a metadata value at its first
// character entity: "Legends &amp; Lattes" came back as "Legends ".
test("epubts-node keeps the whole title of entity-ampersand-in-title.epub", async () => {
  const output = await openNode(
    resolve(config.appTestFixturesDir, "entity-ampersand-in-title.epub"),
  );
  expect(output.meta.openStatus).toBe("opened");
  expect(output.content?.metadata.title).toBe("Legends & Lattes");
}, 30_000);

// LinkeDOM has no XML namespaces, so epub.ts cannot find <opf:metadata> inside
// an unprefixed <package>. jsdom can.
test("epubts-node retries with jsdom when LinkeDOM cannot read the package", async () => {
  const output = await openNode(
    resolve(config.appTestFixturesDir, "epub2-prefixed-metadata.epub"),
  );
  expect(output.meta.openStatus).toBe("opened");
  expect(output.meta.domParser).toBe("jsdom");
  expect(output.content?.metadata.title).toBe("Epub Two Minimal");
}, 30_000);
