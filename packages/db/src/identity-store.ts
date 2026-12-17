import { and, eq, isNull } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { invitation, member, organization, user } from "./schema";
import type { InvitationRow } from "./schema";

export type InvitationDetails = InvitationRow & {
  organizationName: string;
  inviterName: string;
};

export type IdentityStore = {
  membership(
    organizationId: string,
    userId: string,
  ): Promise<{
    memberId: string;
    role: string;
    organizationName: string;
    personal: boolean;
  } | null>;
  findInvitation(id: string): Promise<InvitationDetails | null>;
  close(): Promise<void>;
};

export function createIdentityStore(source: DatabaseSource): IdentityStore {
  const { database, pool } = resolveDatabase(source);

  return {
    async membership(organizationId, userId) {
      const rows = await database
        .select({
          memberId: member.id,
          role: member.role,
          organizationName: organization.name,
          personal: organization.personal,
        })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(member.userId, userId),
            isNull(member.revokedAt),
          ),
        )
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
