import { isRole } from "@v2/contracts";

import type { IdentityMembership } from "./types";

export function identityMembershipOf(membership: {
  memberId: string;
  role: string;
  organizationName: string;
  personal: boolean;
}): IdentityMembership {
  return {
    memberId: membership.memberId,
    role: isRole(membership.role) ? membership.role : "member",
    organizationName: membership.organizationName,
    personal: membership.personal,
  };
}
