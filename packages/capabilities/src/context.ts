import type {
  Actor,
  ChangeBatch,
  Role,
  RoomOwnerPort,
  WorkspaceArchiveScope,
  WorkspaceStatus,
  WorkspaceSurface,
} from "@v2/contracts";

import type { BillingGateway } from "./billing/types";

export type WorkspaceRecord = {
  id: string;
  name: string;
  accountId: string;
  docRoomId: string;
  archived: boolean;
};

export type WorkspaceSummaryRecord = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  surfaces: WorkspaceSurface[];
  lastActivityAt: string;
  touchedBy: string | null;
  archivedAt: string | null;
};

export type NewWorkspaceRecord = {
  id: string;
  name: string;
  status: WorkspaceStatus;
};

export type WorkspaceUpdateRecord = {
  id: string;
  name?: string;
  description?: string | null;
  status?: WorkspaceStatus;
  actorUserId: string | null;
};

export type UpdatedWorkspaceRecord = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
};

export type WorkspaceReader = {
  findById(id: string): Promise<WorkspaceRecord | null>;
  list(
    accountId: string,
    options: { archived: WorkspaceArchiveScope },
  ): Promise<WorkspaceSummaryRecord[]>;
  create(input: {
    accountId: string;
    name: string;
    createdBy: string | null;
    status?: WorkspaceStatus;
  }): Promise<NewWorkspaceRecord>;
  setArchived(input: { id: string; archived: boolean; actorUserId: string | null }): Promise<void>;
  update(input: WorkspaceUpdateRecord): Promise<UpdatedWorkspaceRecord>;
};

export type MembershipRecord = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: Role;
};

export type MemberRecord = MembershipRecord & {
  name: string;
  email: string;
};

export type AccountSummary = {
  id: string;
  name: string;
  role: Role;
  memberCount: number;
};

export type PendingInvitation = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
};

export type OrganizationFacts = {
  emailVerified: boolean;
  ownedOrganizations: number;
};

export type OrganizationView = {
  account: { id: string; name: string; personal: boolean };
  role: Role | null;
  facts: OrganizationFacts;
  owned: AccountSummary[];
  memberOf: AccountSummary[];
  members: MemberRecord[];
  invitations: PendingInvitation[];
};

export type OrganizationGateway = {
  facts(userId: string): Promise<OrganizationFacts | null>;
  view(input: { userId: string; accountId: string }): Promise<OrganizationView | null>;
  membership(input: { organizationId: string; userId: string }): Promise<MembershipRecord | null>;
  member(input: { organizationId: string; memberId: string }): Promise<MemberRecord | null>;
  create(input: { userId: string; name: string; slug: string }): Promise<void>;
  invite(input: { organizationId: string; email: string; role: Role }): Promise<void>;
  remove(input: { organizationId: string; memberId: string }): Promise<void>;
  changeRole(input: { organizationId: string; memberId: string; role: Role }): Promise<void>;
};

export type ChangesPublisher = (batches: readonly ChangeBatch[]) => void;

export type CapabilityContext = {
  actor: Actor;
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  organizations: OrganizationGateway;
  billing: BillingGateway;
  publishChanges?: ChangesPublisher;
};
