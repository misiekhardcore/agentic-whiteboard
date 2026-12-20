import type { Outcome } from "@v2/contracts";

export type SeatDecision = Outcome<{ seats: number }, { error: string }>;

export function resolveSeats(input: { activeMembers: number; requested?: number }): SeatDecision {
  const minimum = Math.max(1, input.activeMembers);
  const seats = input.requested ?? minimum;

  if (seats < minimum) {
    return {
      ok: false,
      error:
        `This organization has ${minimum} active member${minimum === 1 ? "" : "s"}, ` +
        `so the plan needs at least ${minimum} seat${minimum === 1 ? "" : "s"}.`,
    };
  }

  return { ok: true, seats };
}
