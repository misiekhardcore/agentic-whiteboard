import type { Account, IdentityMembership } from "./types";

/**
 * The account a session acts in. The session's active organization is the only
 * tenant, and a membership is what makes it real: an id left in a cookie after
 * a removal resolves to the personal account instead of a tenant the person can
 * no longer reach. A personal account's id is the person's id, and its name is
 * the person's name because nobody else named it.
 */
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
  if (activeOrganizationId !== null && membership !== null) {
    return {
      id: activeOrganizationId,
      organizationId: activeOrganizationId,
      name: membership.organizationName,
    };
  }

  return { id: userId, organizationId: null, name: personName };
}
