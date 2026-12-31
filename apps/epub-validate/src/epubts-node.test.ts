import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { config } from "./config.ts";
import { openNode } from "./epubts-node.ts";

describe("openNode", () => {
  test("opens a committed EPUB 3 test book", async () => {
    const output = await openNode(
      resolve(config.epubFixturesDir, "abbott-flatland.epub"),
    );
    expect(output.meta.openStatus).toBe("opened");
    expect(output.meta.parser).toBe("epubts-node");
    expect(output.meta.parserVersion).toMatch(/^\d+\.\d+\.\d+/);
    expect(output.meta.domParser).toBe("linkedom");
    expect(output.content?.metadata.title).not.toBeNull();
  }, 30_000);

  test("opens EPUB 2 (epubts-node does not reject it)", async () => {
    const output = await openNode(
      resolve(config.appTestFixturesDir, "epub2-minimal.epub"),
    );
    expect(output.meta.openStatus).toBe("opened");
    expect(output.content?.metadata.title).toBe("Epub Two Minimal");
  }, 30_000);

  test("malformed-truncated-zip.epub returns open-failed, with both reasons", async () => {
    const output = await openNode(
      resolve(config.appTestFixturesDir, "malformed-truncated-zip.epub"),
    );
    expect(output.meta.openStatus).toBe("open-failed");
    expect(output.meta.openFailure?.message).toMatch(
      /^linkedom: .*Corrupted zip.*; jsdom: .*Corrupted zip/,
    );
    expect(output.content).toBeUndefined();
  }, 30_000);

  test("a book that takes too long is stopped and returns open-failed", async () => {
    // Read at call time; no subprocess can start this fast.
    process.env["NODE_OPEN_TIMEOUT_MS"] = "1";
    try {
      const output = await openNode(
        resolve(config.appTestFixturesDir, "epub2-minimal.epub"),
      );
      expect(output.meta.openFailure).toEqual({
        category: "Timeout",
        message: "linkedom: exceeded 1ms; jsdom: exceeded 1ms",
      });
    } finally {
      delete process.env["NODE_OPEN_TIMEOUT_MS"];
    }
  }, 30_000);

  test("output satisfies ParserOutput schema invariants (Zod-validated by buildParserOutput)", async () => {
    // buildParserOutput throws if the output is invalid, so any output we get
    // here is already Zod-valid. Spot-check a few schema invariants.
    const output = await openNode(
      resolve(config.epubFixturesDir, "aristotle-nicomachean-ethics.epub"),
    );
    expect(output.schemaVersion).toBe(5);
    expect(["opened", "open-failed", "epub2-unsupported"]).toContain(
      output.meta.openStatus,
    );
    if (output.meta.openStatus === "opened") {
      expect(output.content).toBeDefined();
      expect(output.meta.openFailure).toBeUndefined();
    }
  }, 30_000);
});
