import { describe, expect, it } from "vitest";

import { isJsonValue } from "./json";

describe("isJsonValue", () => {
  it("accepts primitives", () => {
    expect(isJsonValue(null)).toBe(true);
    expect(isJsonValue("x")).toBe(true);
    expect(isJsonValue(true)).toBe(true);
    expect(isJsonValue(42)).toBe(true);
    expect(isJsonValue(Number.NaN)).toBe(false);
  });

  it("accepts arrays of values", () => {
    expect(isJsonValue([1, "two", { three: null }])).toBe(true);
    expect(isJsonValue([Number.POSITIVE_INFINITY])).toBe(false);
  });

  it("accepts flat objects", () => {
    expect(isJsonValue({ a: 1, b: [null, false] })).toBe(true);
    expect(isJsonValue({ a: undefined })).toBe(false);
  });

  it("rejects non-values", () => {
    expect(isJsonValue(undefined)).toBe(false);
    expect(isJsonValue(() => 1)).toBe(false);
  });
});
