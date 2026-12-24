import { describe, expect, it } from "vitest";

import { readErrorText, readFailureBody } from "./readFailure";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 400,
    headers: { "content-type": "application/json" },
  });
}

describe("readFailureBody", () => {
  it("reads error and code from an object body", async () => {
    expect(await readFailureBody(jsonResponse({ error: "boom", code: "E" }))).toEqual({
      error: "boom",
      code: "E",
    });
  });

  it("returns nulls for a non-object body", async () => {
    expect(await readFailureBody(new Response("not json", { status: 502 }))).toEqual({
      error: null,
      code: null,
    });
  });

  it("ignores non-string fields", async () => {
    expect(await readFailureBody(jsonResponse({ error: 42, code: true }))).toEqual({
      error: null,
      code: null,
    });
  });

  it("survives a body that fails to parse", async () => {
    const response = {
      json: () => Promise.reject(new Error("bad")),
    };
    expect(await readFailureBody(response)).toEqual({ error: null, code: null });
  });
});

describe("readErrorText", () => {
  it("returns the body error when present", async () => {
    expect(await readErrorText(jsonResponse({ error: "boom" }), "fallback")).toBe("boom");
  });

  it("falls back when there is no error", async () => {
    expect(await readErrorText(jsonResponse({}), "fallback")).toBe("fallback");
  });
});
