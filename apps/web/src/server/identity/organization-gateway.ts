import { OrganizationActionError } from "@v2/capabilities";
import type {
  MemberRecord,
  MembershipRecord,
  OrganizationGateway,
  OrganizationView,
} from "@v2/capabilities";
import { isRole } from "@v2/contracts";
import type { Role } from "@v2/contracts";
import type { OrganizationViewRow } from "@v2/db";

import { auth } from "./auth";
import { modelConfigStore } from "./model-config-store";
import { organizationStore } from "./organization-store";
import { alreadyAMemberCode } from "./providerCodes";

function roleOf(value: string | null): Role {
  return isRole(value) ? value : "member";
}

function summaryOf(row: { id: string; name: string; role: string | null; memberCount: number }) {
  return {
    organization: { id: row.id, name: row.name, memberCount: row.memberCount },
    member: { role: roleOf(row.role) },
  };
}

function viewOf(row: OrganizationViewRow): OrganizationView {
  return {
    organization: row.organization,
    role: roleOf(row.role),
    facts: row.facts,
    owned: row.owned.map(summaryOf),
    memberOf: row.memberOf.map(summaryOf),
    members: row.members.map((person) => ({ ...person, role: roleOf(person.role) })),
    invitations: row.invitations.map((invitation) => ({
      ...invitation,
      role: roleOf(invitation.role),
    })),
  };
}

const PROVIDER_MESSAGES: Record<string, { code: "invalid-input" | "conflict"; message: string }> = {
  ORGANIZATION_ALREADY_EXISTS: {
    code: "conflict",
    message: "That organization address is taken. Try again.",
  },
  ORGANIZATION_SLUG_ALREADY_TAKEN: {
    code: "conflict",
    message: "That organization address is taken. Try again.",
  },
  [alreadyAMemberCode]: {
    code: "invalid-input",
    message: "That person is already a member.",
  },
  USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION: {
    code: "invalid-input",
    message: "That address already has a pending invitation.",
  },
  MEMBER_NOT_FOUND: { code: "invalid-input", message: "That member could not be found." },
  ROLE_NOT_FOUND: { code: "invalid-input", message: "That role does not exist." },
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION: {
    code: "invalid-input",
    message: "Only an owner or admin can invite people.",
  },
  YOU_ARE_NOT_ALLOWED_TO_INVITE_USER_WITH_THIS_ROLE: {
    code: "invalid-input",
    message: "Only an owner can invite another owner.",
  },
  YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER: {
    code: "invalid-input",
    message: "You cannot remove that member.",
  },
  YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER: {
    code: "invalid-input",
    message: "You cannot change that member's role.",
  },
  ORGANIZATION_MEMBERSHIP_LIMIT_REACHED: {
    code: "invalid-input",
    message: "This organization has reached its member limit.",
  },
};

function providerCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("body" in error)) return undefined;
  const body: unknown = error.body;
  if (typeof body !== "object" || body === null || !("code" in body)) return undefined;
  return typeof body.code === "string" ? body.code : undefined;
}

function providerError(error: unknown): OrganizationActionError {
  const code = providerCode(error);
  if (code !== undefined) {
    const known = PROVIDER_MESSAGES[code];
    if (known !== undefined) return new OrganizationActionError(known.code, known.message);
  }

  console.error(
    "[identity] organization call failed:",
    error instanceof Error ? error.message : error,
  );
  return new OrganizationActionError("unavailable", "That change could not be saved right now.");
}

export function organizationGateway(headers?: Headers): OrganizationGateway {
  function requireHeaders(): Headers {
    if (headers === undefined) {
      throw new OrganizationActionError("unavailable", "That change is not available here.");
    }
    return headers;
  }

  return {
    facts: (userId) => organizationStore().facts(userId),

    view: async (input) => {
      const row = await organizationStore().view(input);
      return row === null ? null : viewOf(row);
    },

    membership: async (input): Promise<MembershipRecord | null> => {
      const row = await organizationStore().membership(input);
      return row === null ? null : { ...row, role: roleOf(row.role) };
    },

    member: async (input): Promise<MemberRecord | null> => {
      const row = await organizationStore().member(input);
      return row === null ? null : { ...row, role: roleOf(row.role) };
    },

    async create({ name, slug }) {
      try {
        await auth.api.createOrganization({
          body: { name, slug },
          headers: requireHeaders(),
        });
      } catch (error) {
        throw providerError(error);
      }
    },

    async invite({ organizationId, email, role }) {
      try {
        await auth.api.createInvitation({
          body: { organizationId, email, role },
          headers: requireHeaders(),
        });
      } catch (error) {
        throw providerError(error);
      }
    },

    async remove({ organizationId, memberId }) {
      const revoked = await organizationStore().revoke({
        organizationId,
        memberId,
        now: new Date(),
      });
      if (!revoked) {
        throw new OrganizationActionError("invalid-input", "That member could not be found.");
      }
    },

    rename: ({ organizationId, name }) => organizationStore().rename({ organizationId, name }),

    setLogo: ({ organizationId, logo }) => organizationStore().setLogo({ organizationId, logo }),

    modelConfig: (organizationId) => modelConfigStore().find(organizationId),

    saveModelConfig: (record) => modelConfigStore().save(record),

    async changeRole({ organizationId, memberId, role }) {
      try {
        await auth.api.updateMemberRole({
          body: { organizationId, memberId, role },
          headers: requireHeaders(),
        });
      } catch (error) {
        throw providerError(error);
      }
    },
  };
}
