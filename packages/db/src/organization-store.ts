import { and, count, eq, isNotNull, isNull } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { invitation, member, organization, user } from "./schema";

export type MembershipRow = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: string;
  personal: boolean;
};

export type MemberRowDetails = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: string;
  name: string;
  email: string;
};

export type OrganizationSummaryRow = {
  id: string;
  name: string;
  role: string;
  memberCount: number;
};

export type OrganizationFactsRow = {
  emailVerified: boolean;
  ownedOrganizations: number;
};

export type OrganizationViewRow = {
  organization: { id: string; name: string; slug: string; logo: string | null; personal: boolean };
  role: string;
  facts: OrganizationFactsRow;
  owned: OrganizationSummaryRow[];
  memberOf: OrganizationSummaryRow[];
  members: MemberRowDetails[];
  invitations: { id: string; email: string; role: string; expiresAt: string }[];
};

export type OrganizationStore = {
  facts(userId: string): Promise<OrganizationFactsRow | null>;
  view(input: { userId: string; organizationId: string }): Promise<OrganizationViewRow | null>;
  membership(input: { organizationId: string; userId: string }): Promise<MembershipRow | null>;
  member(input: { organizationId: string; memberId: string }): Promise<MemberRowDetails | null>;
  revoke(input: { organizationId: string; memberId: string; now: Date }): Promise<boolean>;
  restoreMembership(input: {
    organizationId: string;
    userId: string;
    role: string;
  }): Promise<boolean>;
  rename(input: { organizationId: string; name: string }): Promise<void>;
  setLogo(input: { organizationId: string; logo: string | null }): Promise<void>;
  close(): Promise<void>;
};

export function createOrganizationStore(source: DatabaseSource): OrganizationStore {
  const { database, pool } = resolveDatabase(source);

  async function findPerson(userId: string) {
    const rows = await database
      .select({ id: user.id, name: user.name, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);

    return rows.at(0) ?? null;
  }

  async function membershipsOf(userId: string): Promise<OrganizationSummaryRow[]> {
    const rows = await database
      .select({
        id: organization.id,
        name: organization.name,
        role: member.role,
        memberCount: count(member.id),
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(
        and(eq(member.userId, userId), eq(organization.personal, false), isNull(member.revokedAt)),
      )
      .groupBy(organization.id, organization.name, member.role)
      .orderBy(organization.name);

    return rows.map((row) => ({ ...row, memberCount: Number(row.memberCount) }));
  }

  async function membershipOf(organizationId: string, userId: string) {
    const rows = await database
      .select({
        memberId: member.id,
        organizationId: member.organizationId,
        userId: member.userId,
        role: member.role,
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
  }

  return {
    async facts(userId) {
      const person = await findPerson(userId);
      if (person === null) return null;

      const memberships = await membershipsOf(userId);

      return {
        emailVerified: person.emailVerified,
        ownedOrganizations: memberships.filter((row) => row.role === "owner").length,
      };
    },

    async view({ userId, organizationId }) {
      const person = await findPerson(userId);
      if (person === null) return null;

      const memberships = await membershipsOf(userId);
      const owned = memberships.filter((row) => row.role === "owner");
      const memberOf = memberships.filter((row) => row.role !== "owner");
      const facts = {
        emailVerified: person.emailVerified,
        ownedOrganizations: owned.length,
      };

      if (organizationId === userId) {
        return {
          organization: { id: userId, name: person.name, slug: userId, logo: null, personal: true },
          role: "owner",
          facts,
          owned,
          memberOf,
          members: [],
          invitations: [],
        };
      }

      const organizations = await database
        .select({
          id: organization.id,
          name: organization.name,
          slug: organization.slug,
          logo: organization.logo,
        })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1);
      const org = organizations.at(0);
      if (org === undefined) return null;

      const membership = await membershipOf(organizationId, userId);
      if (membership === null) return null;

      const members = await database
        .select({
          memberId: member.id,
          organizationId: member.organizationId,
          userId: member.userId,
          role: member.role,
          name: user.name,
          email: user.email,
        })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, organizationId), isNull(member.revokedAt)))
        .orderBy(member.createdAt);

      const invitations = await database
        .select({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
        })
        .from(invitation)
        .where(and(eq(invitation.organizationId, organizationId), eq(invitation.status, "pending")))
        .orderBy(invitation.createdAt);

      return {
        organization: {
          id: org.id,
          name: org.name,
          slug: org.slug,
          logo: org.logo,
          personal: false,
        },
        role: membership.role,
        facts,
        owned,
        memberOf,
        members,
        invitations: invitations.map((row) => ({
          id: row.id,
          email: row.email,
          role: row.role ?? "member",
          expiresAt: row.expiresAt.toISOString(),
        })),
      };
    },

    membership: ({ organizationId, userId }) => membershipOf(organizationId, userId),

    async member({ organizationId, memberId }) {
      const rows = await database
        .select({
          memberId: member.id,
          organizationId: member.organizationId,
          userId: member.userId,
          role: member.role,
          name: user.name,
          email: user.email,
        })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(member.id, memberId),
            isNull(member.revokedAt),
          ),
        )
        .limit(1);

      return rows.at(0) ?? null;
    },

    async revoke({ organizationId, memberId, now }) {
      const organizations = await database
        .select({ personal: organization.personal })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1);
      if (organizations.at(0)?.personal !== false) return false;

      const revoked = await database
        .update(member)
        .set({ revokedAt: now })
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(member.id, memberId),
            isNull(member.revokedAt),
          ),
        )
        .returning({ id: member.id });

      return revoked.length > 0;
    },

    async rename({ organizationId, name }) {
      await database.update(organization).set({ name }).where(eq(organization.id, organizationId));
    },

    async setLogo({ organizationId, logo }) {
      await database.update(organization).set({ logo }).where(eq(organization.id, organizationId));
    },

    async restoreMembership({ organizationId, userId, role }) {
      const restored = await database
        .update(member)
        .set({ revokedAt: null, role })
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(member.userId, userId),
            isNotNull(member.revokedAt),
          ),
        )
        .returning({ id: member.id });

      return restored.length > 0;
    },

    close: () => pool.end(),
  };
}
