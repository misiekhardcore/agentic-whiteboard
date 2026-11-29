import type { Role, UserActor } from "@v2/contracts";

/**
 * The tenancy a request acts in: an organization (`organizationId` set) or the
 * person's own account (`organizationId` null, and the person's id as its id).
 * `name` is what the shell's header states, resolved with the account.
 */
export type Account = {
  id: string;
  organizationId: string | null;
  name: string;
};

/** The shape better-auth's `getSession` answers, reduced to what identity needs. */
export type IdentitySession = {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
  };
  session: {
    activeOrganizationId?: string | null;
  };
};

/**
 * A person's membership, read for this request. The role travels with the
 * organization's name so the shell and the policy answer from one read rather
 * than a second lookup after the actor is built.
 */
export type IdentityMembership = {
  role: Role;
  organizationName: string;
};

/**
 * The two questions the actor seam asks the outside world. They are a port so
 * the resolution can be tested without a database or a request context.
 */
export type IdentityDeps = {
  getSession(headers: Headers): Promise<IdentitySession | null>;
  membership(organizationId: string, userId: string): Promise<IdentityMembership | null>;
};

/**
 * A signed-in person, the account they act in, the actor every capability
 * takes, and their role there (`null` for a personal account). `emailVerified`
 * travels with the person because accepting an invitation depends on it: an
 * address nobody has proved they can read is not the invited person.
 */
export type SessionActor = {
  actor: UserActor;
  person: {
    name: string;
    email: string;
    emailVerified: boolean;
  };
  account: Account;
  role: Role | null;
};

export type InvitationForDecision = {
  id: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt: Date;
  organizationId: string;
};
