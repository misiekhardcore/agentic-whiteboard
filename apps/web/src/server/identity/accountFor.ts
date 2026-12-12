import type { Account, IdentityMembership } from "./types";

export function accountFor({
  userId,
  personName,
  activeOrganizationId,
  membership,
}: {
  userId: string;
  personName: string;
  activeOrganizationId: string | null;
  membership: IdentityMembership | null;
}): Account {
  if (activeOrganizationId !== null && membership !== null && !membership.personal) {
    return {
      id: activeOrganizationId,
      organizationId: activeOrganizationId,
      name: membership.organizationName,
    };
  }

  return { id: userId, organizationId: null, name: personName };
}
