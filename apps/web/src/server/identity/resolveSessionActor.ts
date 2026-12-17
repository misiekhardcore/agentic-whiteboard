import { resolveAccountMembership } from "./resolveAccountMembership";
import type { IdentityDeps, SessionActor } from "./types";

export async function resolveSessionActor(
  headers: Headers,
  deps: IdentityDeps,
): Promise<SessionActor | null> {
  const session = await deps.getSession(headers);
  if (session === null) return null;

  const userId = session.user.id;
  const activeOrganizationId = session.session.activeOrganizationId ?? null;
  const { account, membership } = await resolveAccountMembership({
    userId,
    personName: session.user.name,
    activeOrganizationId,
    membership: (organizationId, userId) => deps.membership(organizationId, userId),
  });
  if (membership === null) return null;

  const sharedRole = account.organizationId === null ? null : (membership.role ?? null);

  return {
    actor: { type: "user", userId, accountId: account.id, memberId: membership.memberId },
    person: {
      name: session.user.name,
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      image: session.user.image ?? null,
    },
    account,
    role: sharedRole,
  };
}
