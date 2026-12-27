import { describe, expect, test } from "bun:test";

import { encodeAlignment } from "./alignment-bytes.ts";
import {
  acceptsGzip,
  alignmentResponse,
  isNotModified,
} from "./alignment-http.ts";

const JSON_TEXT = JSON.stringify({ words: ["alice", "was"] });

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/alignment/abc123def456", {
    headers,
  });
}

describe("alignmentResponse", () => {
  const alignment = encodeAlignment(JSON_TEXT);

  test("304 without a body when the browser has the same content", () => {
    // Computed again from scratch: the tag follows the content, not the entry.
    const again = encodeAlignment(JSON_TEXT);
    const response = alignmentResponse(
      again,
      request({ "if-none-match": alignment.etag }),
    );
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(alignment.etag);
    expect(response.body).toBeNull();
  });

  test("the full answer and a new tag when the content differs", async () => {
    const changed = JSON.stringify({ words: ["alice", "sat"] });
    const response = alignmentResponse(
      encodeAlignment(changed),
      request({ "if-none-match": alignment.etag }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("etag")).not.toBe(alignment.etag);
    expect(await response.text()).toBe(changed);
  });

  test("gzipped when the client accepts it, plain otherwise", async () => {
    const gzipped = alignmentResponse(
      alignment,
      request({ "accept-encoding": "gzip, br" }),
    );
    expect(gzipped.headers.get("content-encoding")).toBe("gzip");
    const bytes = await gzipped.bytes();
    expect(gzipped.headers.get("content-length")).toBe(
      String(bytes.byteLength),
    );
    expect(Buffer.from(Bun.gunzipSync(bytes)).toString()).toBe(JSON_TEXT);

    const plain = alignmentResponse(alignment, request());
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(plain.headers.get("content-length")).toBe(
      String(Buffer.byteLength(JSON_TEXT)),
    );
    expect(await plain.text()).toBe(JSON_TEXT);
  });

  test("the browser asks again on every visit", () => {
    const response = alignmentResponse(alignment, request());
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });
});

describe("isNotModified", () => {
  const etag = 'W/"a2-1000-2000"';

  test("null/undefined header never matches", () => {
    expect(isNotModified(null, etag)).toBe(false);
    expect(isNotModified(undefined, etag)).toBe(false);
    expect(isNotModified("", etag)).toBe(false);
  });

  test("exact single-value match", () => {
    expect(isNotModified(etag, etag)).toBe(true);
  });

  test("comma-separated list containing the etag matches", () => {
    expect(isNotModified(`W/"other", ${etag}`, etag)).toBe(true);
    expect(isNotModified(`${etag}, W/"other"`, etag)).toBe(true);
  });

  test("star matches anything", () => {
    expect(isNotModified("*", etag)).toBe(true);
  });

  test("mismatch returns false", () => {
    expect(isNotModified('W/"a2-1000-9999"', etag)).toBe(false);
    expect(isNotModified('W/"other1", W/"other2"', etag)).toBe(false);
  });
});

describe("acceptsGzip", () => {
  test.each([
    [null, false],
    [undefined, false],
    ["", false],
    ["gzip", true],
    ["gzip;q=0.5", true],
    ["gzip;q=0", false],
    ["x-gzip", false],
    ["deflate, gzip, br", true],
    ["deflate, br", false],
  ])("%p -> %p", (header, expected) => {
    expect(acceptsGzip(header)).toBe(expected);
  });
});
