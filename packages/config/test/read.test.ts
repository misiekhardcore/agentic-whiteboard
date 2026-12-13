import { describe, expect, it } from "vitest";

import { envValue, firstOf, integer, optional, required, requiredAll } from "../env/read";

describe("envValue", () => {
  it("reads a value without its surrounding whitespace", () => {
    expect(envValue({ NAME: "  value  " }, "NAME")).toBe("value");
  });

  it("reads an empty or whitespace-only value as absent", () => {
    expect(envValue({}, "NAME")).toBeUndefined();
    expect(envValue({ NAME: "" }, "NAME")).toBeUndefined();
    expect(envValue({ NAME: "   " }, "NAME")).toBeUndefined();
  });
});

describe("optional", () => {
  it("falls back only when the value is absent", () => {
    expect(optional({ NAME: "set" }, "NAME", "fallback")).toBe("set");
    expect(optional({ NAME: "  " }, "NAME", "fallback")).toBe("fallback");
    expect(optional({}, "NAME", "fallback")).toBe("fallback");
  });
});

describe("firstOf", () => {
  it("takes the first name that is set", () => {
    expect(firstOf({ SECOND: "two" }, ["FIRST", "SECOND"])).toBe("two");
    expect(firstOf({ FIRST: "one", SECOND: "two" }, ["FIRST", "SECOND"])).toBe("one");
    expect(firstOf({}, ["FIRST", "SECOND"])).toBeUndefined();
  });
});

describe("required", () => {
  it("returns the value, and names the variable and the reason when it is absent", () => {
    expect(required({ NAME: "set" }, "NAME", "it is needed")).toBe("set");

    expect(() => required({}, "NAME", "it is needed")).toThrow("NAME is required: it is needed");
  });
});

describe("requiredAll", () => {
  const names = ["FIRST", "SECOND"] as const;

  it("returns every value, typed by the list it checked", () => {
    expect(requiredAll({ FIRST: "one", SECOND: "two" }, names)).toEqual({
      FIRST: "one",
      SECOND: "two",
    });
  });

  it("reports every missing variable at once", () => {
    expect(() => requiredAll({ FIRST: " " }, names)).toThrow("SECOND is required");
  });

  it("lets the caller write the message", () => {
    expect(() => requiredAll({}, names, (missing) => `missing ${missing.join("+")}`)).toThrow(
      "missing FIRST+SECOND",
    );
  });
});

describe("integer", () => {
  it("reads the fallback when the value is absent", () => {
    expect(integer({}, "PORT", 3000, { min: 1, max: 65_535 })).toBe(3000);
  });

  it("parses a value inside the limits", () => {
    expect(integer({ PORT: " 3100 " }, "PORT", 3000, { min: 1, max: 65_535 })).toBe(3100);
  });

  it("refuses a value outside the limits and names the variable", () => {
    expect(() => integer({ PORT: "0" }, "PORT", 3000, { min: 1 })).toThrow(/PORT/);
    expect(() => integer({ PORT: "tls" }, "PORT", 3000, { min: 1, max: 65_535 })).toThrow(/PORT/);
    expect(() => integer({ PORT: "70000" }, "PORT", 3000, { min: 1, max: 65_535 })).toThrow(
      /PORT/,
    );
  });
});
