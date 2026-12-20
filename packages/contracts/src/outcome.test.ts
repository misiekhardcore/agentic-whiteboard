import { describe, expect, it } from "vitest";

import type { Result } from "./capability";
import type { Outcome } from "./outcome";

describe("the shared outcome", () => {
  it("carries the payload of an ok result and the data of a refused one", () => {
    const created: Outcome<{ id: string }> = { ok: true, id: "ws-1" };
    expect(created).toEqual({ ok: true, id: "ws-1" });

    const refused: Outcome<Record<string, unknown>, { holder: string | null }> = {
      ok: false,
      holder: "instance-a",
    };
    expect(refused).toEqual({ ok: false, holder: "instance-a" });

    const bare: Outcome = { ok: false };
    expect(bare.ok).toBe(false);
  });

  it("is the shape a capability result is built from", () => {
    const refused: Result<{ name: string }> = {
      ok: false,
      code: "forbidden",
      error: "No.",
    };
    const outcome: Outcome<{ name: string }, { code: string; error: string }> = refused;

    expect(outcome).toMatchObject({ ok: false, code: "forbidden", error: "No." });
  });
});
