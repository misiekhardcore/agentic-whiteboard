import type { Outcome } from "@v2/contracts";
import { describe, expect, expectTypeOf, it } from "vitest";

import { planById, planDifference } from "./plans";
import type { SeatDecision } from "./seats";
import { resolveSeats } from "./seats";

function plan(id: "free" | "pro" | "team" | "enterprise") {
  const found = planById(id);
  if (found === null) throw new Error(`missing plan ${id}`);
  return found;
}

describe("the seat count a checkout may use", () => {
  it("spells the decision as an outcome", () => {
    expectTypeOf<SeatDecision>().toEqualTypeOf<Outcome<{ seats: number }, { error: string }>>();
  });

  it("counts every active member when no quantity is asked for", () => {
    expect(resolveSeats({ activeMembers: 3 })).toEqual({ ok: true, seats: 3 });
    expect(resolveSeats({ activeMembers: 1 })).toEqual({ ok: true, seats: 1 });
  });

  it("allows buying more seats than there are members", () => {
    expect(resolveSeats({ activeMembers: 3, requested: 5 })).toEqual({ ok: true, seats: 5 });
  });

  it("refuses fewer seats than active members and names the number", () => {
    const result = resolveSeats({ activeMembers: 3, requested: 2 });

    if (result.ok) throw new Error("expected the seat count to be refused");
    expect(result.error).toContain("3");
  });
});

describe("the difference between two plans", () => {
  it("states what an upgrade adds in credits and money", () => {
    expect(planDifference(plan("free"), plan("pro"))).toEqual({
      creditsPerMonth: 1440,
      priceMonthlyCents: 2000,
    });
  });

  it("states what a downgrade removes as a negative difference", () => {
    expect(planDifference(plan("team"), plan("free"))).toEqual({
      creditsPerMonth: -1440,
      priceMonthlyCents: -5000,
    });
  });
});
