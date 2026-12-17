export type SeatDecision = { ok: true; seats: number } | { ok: false; error: string };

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
