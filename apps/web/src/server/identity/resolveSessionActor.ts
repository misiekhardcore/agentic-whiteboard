import { resolveMembership } from "./resolveMembership";
import type { IdentityDeps, SessionActor } from "./types";

export async function resolveSessionActor(
  headers: Headers,
  deps: IdentityDeps,
): Promise<SessionActor | null> {
  const session = await deps.getSession(headers);
  if (session === null) return null;

  const userId = session.user.id;
  const activeOrganizationId = session.session.activeOrganizationId ?? null;
  const membership = await resolveMembership({
    userId,
    activeOrganizationId,
    membership: (input) => deps.membership(input),
  });

  return {
    actor: {
      type: "user",
      userId,
      organizationId: membership.organizationId,
      memberId: membership.memberId,
    },
    person: {
      name: session.user.name,
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      image: session.user.image ?? null,
    },
    organization: {
      id: membership.organizationId,
      name: membership.organizationName,
      personal: membership.personal,
    },
    role: membership.personal ? null : membership.role,
  };
}
