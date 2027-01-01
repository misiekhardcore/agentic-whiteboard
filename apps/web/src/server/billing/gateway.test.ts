import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./gateway.ts", import.meta.url), "utf8");

describe("the billing gateway", () => {
  it("reads the person's credits from the ledger rather than the entitlement's counter", () => {
    expect(source).not.toMatch(/creditsUsed|credits_used/);
    expect(source).toContain("usage({");
  });
});
