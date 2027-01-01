import type { Role, UserActor } from "@v2/contracts";

export type Organization = {
  id: string;
  name: string;
  personal: boolean;
};

export type StoredMembership = {
  memberId: string;
  organizationId: string;
  role: string;
  organizationName: string;
  personal: boolean;
};

export type IdentityMembership = {
  memberId: string;
  organizationId: string;
  role: Role;
  organizationName: string;
  personal: boolean;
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

export type IdentityDeps = {
  getSession(headers: Headers): Promise<IdentitySession | null>;
  membership(input: {
    userId: string;
    activeOrganizationId: string | null;
  }): Promise<StoredMembership | null>;
};

export type SessionActor = {
  actor: UserActor;
  person: {
    name: string;
    email: string;
    emailVerified: boolean;
    image?: string | null;
  };
  organization: Organization;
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
