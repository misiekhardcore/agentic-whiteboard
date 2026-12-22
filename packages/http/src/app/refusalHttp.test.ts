import type { RefusalCode } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { refusalHttp } from "./refusalHttp";

const cases: readonly [RefusalCode, number][] = [
  ["invalid-input", 400],
  ["not-found", 404],
  ["read-only", 403],
  ["forbidden", 403],
  ["conflict", 409],
  ["unavailable", 503],
  ["too-large", 413],
  ["limit-reached", 400],
  ["unsupported-type", 415],
];

describe("a refusal's HTTP answer", () => {
  it.each(cases)("maps %s to %i", (code, status) => {
    expect(refusalHttp({ code, error: "Nope." })).toEqual({
      status,
      body: { code, error: "Nope." },
    });
  });

  it("covers every refusal code exactly once", () => {
    expect(cases).toHaveLength(9);
    expect(new Set(cases.map(([code]) => code)).size).toBe(cases.length);
  });
});
