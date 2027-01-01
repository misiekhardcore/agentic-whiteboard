import { loadPackages } from "@v2/config/workspace";
import { describe, expect, it } from "vitest";

describe("the contracts package", () => {
  it("keeps the contracts package free of runtime dependencies", async () => {
    const contracts = (await loadPackages()).find((pkg) => pkg.name === "@v2/contracts");
    if (contracts === undefined) throw new Error("The contracts package is missing");

    expect(Object.keys(contracts.manifest.dependencies ?? {})).toEqual([]);
  });
});
