import { isRole } from "@v2/contracts";
import { headers } from "next/headers";
import { cache } from "react";

import { headerSession } from "./headerSession";
import { identityStore } from "./identityStore";
import { resolveSessionActor } from "./resolveSessionActor";
import type { SessionActor } from "./types";

export const requireActor = cache(async (): Promise<SessionActor | null> => {
  const requestHeaders = await headers();
  const store = identityStore();

  return resolveSessionActor(requestHeaders, {
    getSession: headerSession,
    membership: async (organizationId, userId) => {
      const membership = await store.membership(organizationId, userId);
      if (membership === null) return null;

      return {
        role: isRole(membership.role) ? membership.role : "member",
        organizationName: membership.organizationName,
        personal: membership.personal,
      };
    },
  });
});
