import { describe, expect, it } from "vitest";

import { isRunBudget } from "./credits";

describe("isRunBudget", () => {
  it("accepts a full budget", () => {
    expect(
      isRunBudget({
        limit: 60,
        used: 0,
        reserved: 0,
        remaining: 60,
        grant: 2,
        allowed: true,
        periodEnd: "2026-01-01T00:00:00.000Z",
        planId: "free",
        upgrade: { planId: "pro", name: "Pro" },
      }),
    ).toBe(true);
  });

  it("accepts a null upgrade and period end", () => {
    expect(
      isRunBudget({
        limit: 60,
        used: 0,
        reserved: 0,
        remaining: 60,
        grant: 2,
        allowed: true,
        periodEnd: null,
        planId: "free",
        upgrade: null,
      }),
    ).toBe(true);
  });

  it("rejects a malformed budget", () => {
    expect(isRunBudget(null)).toBe(false);
    expect(isRunBudget({ limit: 60 })).toBe(false);
    expect(
      isRunBudget({
        limit: 60,
        used: 0,
        reserved: 0,
        remaining: 60,
        grant: 2,
        allowed: true,
        periodEnd: null,
        planId: "free",
        upgrade: { planId: "pro" },
      }),
    ).toBe(false);
  });
});
