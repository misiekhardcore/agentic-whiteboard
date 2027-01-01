import { isRole } from "@v2/contracts";

import type { IdentityMembership, StoredMembership } from "./types";

export function identityMembershipOf(membership: StoredMembership): IdentityMembership {
  return {
    memberId: membership.memberId,
    organizationId: membership.organizationId,
    role: isRole(membership.role) ? membership.role : "member",
    organizationName: membership.organizationName,
    personal: membership.personal,
  };
}
