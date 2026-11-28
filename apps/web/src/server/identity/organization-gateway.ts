import { AccountActionError } from "@v2/capabilities";
import type {
  MemberRecord,
  MembershipRecord,
  OrganizationGateway,
  OrganizationView,
} from "@v2/capabilities";
import { isRole } from "@v2/contracts";
import type { Role } from "@v2/contracts";
import { createOrganizationStore } from "@v2/db";
import type { OrganizationStore, OrganizationViewRow } from "@v2/db";

import { databaseHandle } from "../database";

import { auth } from "./auth";

let cached: OrganizationStore | null = null;

/** The organization reads, over the process's one connection pool. */
function organizationStore(): OrganizationStore {
  if (cached !== null) return cached;

  cached = createOrganizationStore(databaseHandle);
  return cached;
}

/**
 * The schema stores a role as text because better-auth does. An unknown value
 * is read as `member`, the least privileged role, rather than trusted.
 */
function roleOf(value: string | null): Role {
  return isRole(value) ? value : "member";
}

function viewOf(row: OrganizationViewRow): OrganizationView {
  return {
    account: row.account,
    role: row.role === null ? null : roleOf(row.role),
    facts: row.facts,
    owned: row.owned.map((account) => ({ ...account, role: roleOf(account.role) })),
    memberOf: row.memberOf.map((account) => ({ ...account, role: roleOf(account.role) })),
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
  USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION: {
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

/**
 * A provider refusal becomes one sentence. Everything unrecognised is logged
 * and answered as unavailable, so a provider code is never shown raw.
 */
function providerError(error: unknown): AccountActionError {
  const code = providerCode(error);
  if (code !== undefined) {
    const known = PROVIDER_MESSAGES[code];
    if (known !== undefined) return new AccountActionError(known.code, known.message);
  }

  console.error(
    "[identity] organization call failed:",
    error instanceof Error ? error.message : error,
  );
  return new AccountActionError("unavailable", "That change could not be saved right now.");
}

/**
 * The organization port over better-auth and the identity store. The app owns
 * the request's headers here, so the kernel never holds a session: a write
 * either has the request-scoped port or cannot be called.
 */
export function organizationGateway(headers?: Headers): OrganizationGateway {
  function requireHeaders(): Headers {
    if (headers === undefined) {
      throw new AccountActionError("unavailable", "That change is not available here.");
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
      try {
        await auth.api.removeMember({
          body: { organizationId, memberIdOrEmail: memberId },
          headers: requireHeaders(),
        });
      } catch (error) {
        throw providerError(error);
      }
    },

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
