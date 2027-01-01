import { describe, expect, it } from "vitest";

import { parseHttpError } from "./parseHttpError";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("the shared HTTP error parser", () => {
  it("turns an error body into the outcome refusal", async () => {
    expect(
      await parseHttpError(jsonResponse(403, { code: "forbidden", error: "Not allowed." })),
    ).toEqual({
      ok: false,
      status: 403,
      code: "forbidden",
      error: "Not allowed.",
    });
  });

  it("keeps a code when the body has no sentence", async () => {
    expect(await parseHttpError(jsonResponse(409, { code: "conflict" }))).toEqual({
      ok: false,
      status: 409,
      code: "conflict",
      error: "The request failed.",
    });
  });

  it("uses the caller's fallback when the body has no sentence", async () => {
    expect(
      await parseHttpError(
        jsonResponse(409, { status: "already-answered" }),
        "This approval could not be answered.",
      ),
    ).toEqual({
      ok: false,
      status: 409,
      error: "This approval could not be answered.",
    });
  });

  it("falls back when the body is not a JSON object", async () => {
    expect(await parseHttpError(new Response("gateway down", { status: 502 }))).toEqual({
      ok: false,
      status: 502,
      error: "The request failed.",
    });
    expect(await parseHttpError(new Response(null, { status: 500 }))).toEqual({
      ok: false,
      status: 500,
      error: "The request failed.",
    });
    expect(await parseHttpError(jsonResponse(400, ["not", "an", "object"]))).toEqual({
      ok: false,
      status: 400,
      error: "The request failed.",
    });
  });
});
