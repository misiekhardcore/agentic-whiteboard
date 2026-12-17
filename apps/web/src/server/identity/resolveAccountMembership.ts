import { accountFor } from "./accountFor";
import type { Account, IdentityMembership } from "./types";

export async function resolveAccountMembership(input: {
  userId: string;
  personName: string;
  activeOrganizationId: string | null;
  membership(organizationId: string, userId: string): Promise<IdentityMembership | null>;
}): Promise<{ account: Account; membership: IdentityMembership | null }> {
  const activeMembership =
    input.activeOrganizationId === null
      ? null
      : await input.membership(input.activeOrganizationId, input.userId);

  const account = accountFor({
    userId: input.userId,
    personName: input.personName,
    activeOrganizationId: input.activeOrganizationId,
    membership: activeMembership,
  });

  const membership =
    account.organizationId !== null
      ? activeMembership
      : activeMembership?.personal === true
        ? activeMembership
        : await input.membership(input.userId, input.userId);

  return { account, membership };
}
