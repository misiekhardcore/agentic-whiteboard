import { CHANGE_KEYS } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { VIEW_CHANGE_KEYS } from "./change-key-registry";

describe("change key registry", () => {
  it("every registry key is a known change key", () => {
    const known = new Set(
      Object.values(CHANGE_KEYS).filter((value) => typeof value === "string") as string[],
    );

    for (const keys of Object.values(VIEW_CHANGE_KEYS)) {
      for (const key of keys) {
        if (key === "workspace:*") continue;
        expect(known.has(key) || /^workspace:/.test(key)).toBe(true);
      }
    }
  });
});
