import { describe, expect, it } from "vitest";

import { capabilityOutcome } from "./outcome";

describe("capabilityOutcome", () => {
  it("wraps a successful answer as ready", async () => {
    await expect(capabilityOutcome(Promise.resolve({ ok: true, value: 1 }))).resolves.toEqual({
      state: "ready",
      value: { ok: true, value: 1 },
    });
  });

  it("wraps a refusal with its code and message", async () => {
    await expect(
      capabilityOutcome(Promise.resolve({ ok: false, code: "not-found", error: "Missing." })),
    ).resolves.toEqual({ state: "refused", code: "not-found", message: "Missing." });
  });
});
