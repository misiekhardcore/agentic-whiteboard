import { identityMembershipOf } from "./membershipOf";
import type { IdentityMembership, StoredMembership } from "./types";

export async function resolveMembership(input: {
  userId: string;
  activeOrganizationId: string | null;
  membership(values: {
    userId: string;
    activeOrganizationId: string | null;
  }): Promise<StoredMembership | null>;
}): Promise<IdentityMembership> {
  const row = await input.membership({
    userId: input.userId,
    activeOrganizationId: input.activeOrganizationId,
  });
  if (row === null) throw new Error("A signed-in person has no live membership.");

  return identityMembershipOf(row);
}
