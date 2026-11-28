import { and, count, eq } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { invitation, member, organization, user } from "./schema";

/** A person's membership, in the terms authorization needs it. */
export type MembershipRow = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: string;
};

/** A member with the person fields the members list shows. */
export type MemberRowDetails = MembershipRow & {
  name: string;
  email: string;
};

/** An organization the person belongs to, with its size. */
export type AccountSummaryRow = {
  id: string;
  name: string;
  role: string;
  memberCount: number;
};

/** What creating an organization is gated on. */
export type OrganizationFactsRow = {
  emailVerified: boolean;
  ownedOrganizations: number;
};

/** The Organization section's read. */
export type OrganizationViewRow = {
  account: { id: string; name: string; personal: boolean };
  role: string | null;
  facts: OrganizationFactsRow;
  owned: AccountSummaryRow[];
  memberOf: AccountSummaryRow[];
  members: MemberRowDetails[];
  invitations: { id: string; email: string; role: string; expiresAt: string }[];
};

export type OrganizationStore = {
  facts(userId: string): Promise<OrganizationFactsRow | null>;
  view(input: { userId: string; accountId: string }): Promise<OrganizationViewRow | null>;
  membership(input: { organizationId: string; userId: string }): Promise<MembershipRow | null>;
  member(input: { organizationId: string; memberId: string }): Promise<MemberRowDetails | null>;
  close(): Promise<void>;
};

/**
 * The organization reads, as rows. The role rules live in the capability
 * table; this store only answers what the rows say, so a rule can change
 * without a query changing and a query can change without a rule moving.
 *
 * `close` ends the pool, including one the store was handed.
 */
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

  async function membershipsOf(userId: string): Promise<AccountSummaryRow[]> {
    const rows = await database
      .select({
        id: organization.id,
        name: organization.name,
        role: member.role,
        memberCount: count(member.id),
      })
      .from(member)
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .where(eq(member.userId, userId))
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
      })
      .from(member)
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId)))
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

    async view({ userId, accountId }) {
      const person = await findPerson(userId);
      if (person === null) return null;

      const memberships = await membershipsOf(userId);
      const owned = memberships.filter((row) => row.role === "owner");
      const memberOf = memberships.filter((row) => row.role !== "owner");
      const facts = {
        emailVerified: person.emailVerified,
        ownedOrganizations: owned.length,
      };

      if (accountId === userId) {
        return {
          account: { id: userId, name: person.name, personal: true },
          role: null,
          facts,
          owned,
          memberOf,
          members: [],
          invitations: [],
        };
      }

      const organizations = await database
        .select({ id: organization.id, name: organization.name })
        .from(organization)
        .where(eq(organization.id, accountId))
        .limit(1);
      const org = organizations.at(0);
      if (org === undefined) return null;

      const membership = await membershipOf(accountId, userId);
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
        .where(eq(member.organizationId, accountId))
        .orderBy(member.createdAt);

      const invitations = await database
        .select({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          expiresAt: invitation.expiresAt,
        })
        .from(invitation)
        .where(and(eq(invitation.organizationId, accountId), eq(invitation.status, "pending")))
        .orderBy(invitation.createdAt);

      return {
        account: { id: org.id, name: org.name, personal: false },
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
        .where(and(eq(member.organizationId, organizationId), eq(member.id, memberId)))
        .limit(1);

      return rows.at(0) ?? null;
    },

    close: () => pool.end(),
  };
}
