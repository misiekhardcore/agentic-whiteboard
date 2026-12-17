import type { Role, UserActor } from "@v2/contracts";

export type Account = {
  id: string;
  organizationId: string | null;
  name: string;
};

export type IdentitySession = {
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    image?: string | null;
  };
  session: {
    activeOrganizationId?: string | null;
  };
};

export type IdentityMembership = {
  memberId: string;
  role: Role;
  organizationName: string;
  personal: boolean;
};

export type IdentityDeps = {
  getSession(headers: Headers): Promise<IdentitySession | null>;
  membership(organizationId: string, userId: string): Promise<IdentityMembership | null>;
};

export type SessionActor = {
  actor: UserActor;
  person: {
    name: string;
    email: string;
    emailVerified: boolean;
    image?: string | null;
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
