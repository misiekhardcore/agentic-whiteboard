import { and, eq } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { invitation, member, organization, user } from "./schema";
import type { InvitationRow } from "./schema";

/** An invitation plus the names the accept page shows before a decision. */
export type InvitationDetails = InvitationRow & {
  organizationName: string;
  inviterName: string;
};

export type IdentityStore = {
  /** This person's membership right now, with the name the shell states. */
  membership(
    organizationId: string,
    userId: string,
  ): Promise<{ role: string; organizationName: string } | null>;
  findInvitation(id: string): Promise<InvitationDetails | null>;
  close(): Promise<void>;
};

/**
 * The identity reads the app performs outside better-auth's own API: the
 * membership a session's active organization is checked against, and the
 * invitation the accept page renders. Row access only; the rules live in the
 * app.
 *
 * `close` ends the pool, including one the store was handed.
 */
export function createIdentityStore(source: DatabaseSource): IdentityStore {
  const { database, pool } = resolveDatabase(source);

  return {
    async membership(organizationId, userId) {
      const rows = await database
        .select({ role: member.role, organizationName: organization.name })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
        .limit(1);

      return rows.at(0) ?? null;
    },

    async findInvitation(id) {
      const rows = await database
        .select({
          invitation,
          organizationName: organization.name,
          inviterName: user.name,
        })
        .from(invitation)
        .innerJoin(organization, eq(organization.id, invitation.organizationId))
        .innerJoin(user, eq(user.id, invitation.inviterId))
        .where(eq(invitation.id, id))
        .limit(1);

      const row = rows.at(0);
      if (row === undefined) return null;

      return {
        ...row.invitation,
        organizationName: row.organizationName,
        inviterName: row.inviterName,
      };
    },

    close: () => pool.end(),
  };
}
