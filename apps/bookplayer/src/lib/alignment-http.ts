/**
 * The HTTP answer for one alignment: 304 when the browser already has this
 * content, else the bytes, gzipped when the client accepts it.
 */

import type { AlignmentBytes } from "./alignment-bytes.ts";

export function alignmentResponse(
  { gzip, etag }: AlignmentBytes,
  request: Request,
): Response {
  const headers = { ETag: etag, "Cache-Control": "no-cache" };
  if (isNotModified(request.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers });
  }

  const asGzip = acceptsGzip(request.headers.get("accept-encoding"));
  const body = asGzip ? gzip : Bun.gunzipSync(gzip);
  return new Response(body, {
    status: 200,
    headers: {
      ...headers,
      "Content-Type": "application/json",
      "Content-Length": String(body.byteLength),
      ...(asGzip ? { "Content-Encoding": "gzip" } : {}),
    },
  });
}

/**
 * True when the If-None-Match header (a comma-separated list of etags, or
 * "*") matches the given etag. Exact string comparison per token — no weak
 * comparison quirks since we only ever emit our own weak etags.
 */
export function isNotModified(
  ifNoneMatch: string | null | undefined,
  etag: string,
): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((token) => token.trim())
    .some((token) => token === "*" || token === etag);
}

/**
 * True when the Accept-Encoding header lists "gzip" with a nonzero q value (a
 * bare token or explicit q > 0). Any other token (e.g. "x-gzip") does not
 * match.
 */
export function acceptsGzip(
  acceptEncoding: string | null | undefined,
): boolean {
  if (!acceptEncoding) return false;
  const tokens = acceptEncoding
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const [name, ...params] = token.split(";").map((part) => part.trim());
    if (name?.toLowerCase() !== "gzip") continue;
    const qParam = params.find((param) => param.toLowerCase().startsWith("q="));
    if (qParam) {
      const q = Number.parseFloat(qParam.slice(2));
      if (!Number.isNaN(q) && q === 0) continue;
    }
    return true;
  }
  return false;
}
