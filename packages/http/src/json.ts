import type { IncomingMessage, ServerResponse } from "node:http";

/** The largest body a service door reads. */
export const MAX_BODY_BYTES = 256 * 1024;

/**
 * Writes a JSON answer. A `null` body writes the status alone, which is what a
 * `204` needs; `headers` carries the few response policies a door adds on top
 * (the agent service answers `no-store`).
 */
export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  if (body === null) {
    response.writeHead(status, headers);
    response.end();
    return;
  }

  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    ...headers,
  });
  response.end(payload);
}

/**
 * Reads a JSON body. An empty body reads as `null`; a body over `maxBytes` or
 * malformed JSON throws, so the route answers the refusal it defines.
 */
export async function readJson(
  request: IncomingMessage,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += buffer.length;
    if (size > maxBytes) throw new Error("The request body is too large.");
    chunks.push(buffer);
  }

  if (size === 0) return null;
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
