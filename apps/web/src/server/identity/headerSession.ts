import { auth } from "./auth";
import type { IdentitySession } from "./types";

export async function headerSession(headers: Headers): Promise<IdentitySession | null> {
  const session = await auth.api.getSession({ headers });
  if (session === null) return null;

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      emailVerified: session.user.emailVerified,
      image: session.user.image ?? null,
    },
    session: {
      activeOrganizationId: session.session.activeOrganizationId ?? null,
    },
  };
}
