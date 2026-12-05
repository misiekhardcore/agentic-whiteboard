import type {
  Actor,
  ChangeBatch,
  Role,
  RoomOwnerPort,
  WorkspaceStatus,
  WorkspaceSurface,
} from "@v2/contracts";

import type { BillingGateway } from "./billing/types";

/** The workspace fields authorization needs. The database row is mapped to this. */
export type WorkspaceRecord = {
  id: string;
  name: string;
  accountId: string;
  docRoomId: string;
  archived: boolean;
};

/** One row of the workspaces index, as the card renders it. */
export type WorkspaceSummaryRecord = {
  id: string;
  name: string;
  description: string | null;
  status: WorkspaceStatus;
  surfaces: WorkspaceSurface[];
  /** ISO timestamp: the newest activity, or the row's creation when none is recorded. */
  lastActivityAt: string;
  /** The person the newest activity names; `null` when it was the account itself. */
  touchedBy: string | null;
};

/** The row a blank create inserts. */
export type NewWorkspaceRecord = {
  id: string;
  name: string;
  status: WorkspaceStatus;
};

/**
 * The workspace metadata port implemented by the app; the kernel never opens a
 * connection. It reads the single row an operation authorizes against, the
 * account's index, and seeds the blank row a create owns.
 */
export type WorkspaceReader = {
  findById(id: string): Promise<WorkspaceRecord | null>;
  listForAccount(
    accountId: string,
    options: { includeArchived: boolean },
  ): Promise<WorkspaceSummaryRecord[]>;
  create(input: {
    accountId: string;
    name: string;
    createdBy: string | null;
  }): Promise<NewWorkspaceRecord>;
  /**
   * Sets or clears the row's archive stamp and records the lifecycle change as
   * activity, so the index shows who archived or restored it. The row is the
   * only copy of the fact; the room owner enforces read-only from it.
   */
  setArchived(input: { id: string; archived: boolean; actorUserId: string | null }): Promise<void>;
};

/** A person's membership row, as the account actions authorize against it. */
export type MembershipRecord = {
  memberId: string;
  organizationId: string;
  userId: string;
  role: Role;
};

/** A member with the person fields the members list shows. */
export type MemberRecord = MembershipRecord & {
  name: string;
  email: string;
};

/** An organization the person belongs to, as the account list shows it. */
export type AccountSummary = {
  id: string;
  name: string;
  role: Role;
  memberCount: number;
};

/** One live invitation, as the pending list shows it. */
export type PendingInvitation = {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
};

/** What creating an organization is gated on, read fresh for the call. */
export type OrganizationFacts = {
  emailVerified: boolean;
  /** Organizations this person owns. One is the cap; memberships do not count. */
  ownedOrganizations: number;
};

/** The Organization section's whole read: the active account and the person's own. */
export type OrganizationView = {
  account: { id: string; name: string; personal: boolean };
  /** The person's role in this account, or `null` for their personal account. */
  role: Role | null;
  facts: OrganizationFacts;
  owned: AccountSummary[];
  memberOf: AccountSummary[];
  members: MemberRecord[];
  invitations: PendingInvitation[];
};

/**
 * The identity writes and reads the account capabilities need. The app
 * implements it over better-auth and the identity store; the kernel holds no
 * session, header or database client, so a capability can be tested with this
 * port and nothing else.
 */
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

/**
 * The transport seam publication goes through. The app schedules it and posts
 * to the gateway; the kernel only hands over the batches it derived.
 */
export type ChangesPublisher = (batches: readonly ChangeBatch[]) => void;

export type CapabilityContext = {
  actor: Actor;
  workspaces: WorkspaceReader;
  rooms: RoomOwnerPort;
  organizations: OrganizationGateway;
  billing: BillingGateway;
  /**
   * Where a successful write's declared changes go. It is a port for the same
   * reason the others are: the kernel owns the rule, the app owns the transport.
   * A context built outside a request (a seed, a migration, a test harness)
   * leaves it out, and the call still succeeds.
   */
  publishChanges?: ChangesPublisher;
};
