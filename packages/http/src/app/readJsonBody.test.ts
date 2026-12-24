import { describe, expect, it } from "vitest";

import { readJsonBody } from "./readJsonBody";

describe("readJsonBody", () => {
  it("returns the parsed JSON", async () => {
    const request = { json: () => Promise.resolve({ a: 1 }) };
    expect(await readJsonBody(request)).toEqual({ a: 1 });
  });

  it("returns null when parsing fails", async () => {
    const request = { json: () => Promise.reject(new Error("bad")) };
    expect(await readJsonBody(request)).toBeNull();
  });
});
