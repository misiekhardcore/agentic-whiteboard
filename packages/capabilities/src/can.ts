import type { Actor, Role } from "@v2/contracts";

/** The two actors every policy answers for. */
type Caller = "human" | "agent";

export const WORKSPACE_ACTIONS = ["workspace.read", "workspace.write"] as const;

export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export type WorkspaceResource = {
  accountId: string;
  archived: boolean;
};

/**
 * The account-management operations the roles decide. They are one table with
 * the workspace actions rather than a second policy: a person's click and an
 * agent's proposal reach the same answer, and a new operation with no rule does
 * not typecheck.
 */
export const ACCOUNT_ACTIONS = [
  "member.read",
  "member.invite",
  "member.remove",
  "member.changeRole",
  "organization.rename",
] as const;

export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

/**
 * Billing is its own fact: a member reads it, and only an owner or admin
 * changes the plan. A personal account is managed by the person it is.
 */
export const BILLING_ACTIONS = ["billing.read", "billing.manage"] as const;

export type BillingAction = (typeof BILLING_ACTIONS)[number];

export type BillingResource = {
  ownerType: "person" | "organization";
  ownerId: string;
  role: Role | null;
};

/**
 * The row a capability authorizes: the acting person's membership, read fresh
 * for this call, plus the member being acted on when the operation names one.
 * A role here is never the session's copy, so a change takes effect on the next
 * request rather than on the next sign-in.
 */
export type AccountResource = {
  accountId: string;
  role: Role;
  targetUserId?: string;
  targetRole?: Role;
  assignedRole?: Role;
};

type Policy = (actor: Actor, resource: WorkspaceResource) => boolean;
type AccountPolicy = (actor: Actor, resource: AccountResource) => boolean;
type BillingPolicy = (actor: Actor, resource: BillingResource) => boolean;

/**
 * One table for both actors. A person's click and an agent's proposal differ in
 * who answers, never in what runs, so the rule lives in one cell each rather
 * than in a branch at each entry point.
 */
const POLICY: Record<WorkspaceAction, Record<Caller, Policy>> = {
  "workspace.read": {
    human: (actor, resource) => actor.accountId === resource.accountId,
    agent: (actor, resource) => actor.accountId === resource.accountId,
  },
  "workspace.write": {
    human: (actor, resource) => actor.accountId === resource.accountId,
    agent: (actor, resource) => actor.accountId === resource.accountId,
  },
};

function manager(role: Role): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Owners and admins manage the account; a member does not. Nobody changes their
 * own membership, an admin neither removes, re-roles nor creates an owner, and
 * only an owner renames the account. The agent holds no seat, so every account
 * action is false for it.
 */
const ACCOUNT_POLICY: Record<AccountAction, Record<Caller, AccountPolicy>> = {
  "member.read": {
    human: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  "member.invite": {
    human: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  "member.remove": {
    human: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner"),
    agent: () => false,
  },
  "member.changeRole": {
    human: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner") &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  "organization.rename": {
    human: (_actor, resource) => resource.role === "owner",
    agent: () => false,
  },
};

/**
 * A personal account is its person's own, so the person answers for it. A
 * shared account is the role's: every member reads billing, an owner or admin
 * changes it, and the agent never does either.
 */
const BILLING_POLICY: Record<BillingAction, Record<Caller, BillingPolicy>> = {
  "billing.read": {
    human: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null,
    agent: () => false,
  },
  "billing.manage": {
    human: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null && manager(resource.role),
    agent: () => false,
  },
};

export function can(actor: Actor, action: WorkspaceAction, resource: WorkspaceResource): boolean;
export function can(actor: Actor, action: AccountAction, resource: AccountResource): boolean;
export function can(actor: Actor, action: BillingAction, resource: BillingResource): boolean;
export function can(
  actor: Actor,
  action: WorkspaceAction | AccountAction | BillingAction,
  resource: WorkspaceResource | AccountResource | BillingResource,
): boolean {
  const caller: "human" | "agent" = actor.type === "user" ? "human" : "agent";

  if ((BILLING_ACTIONS as readonly string[]).includes(action)) {
    return BILLING_POLICY[action as BillingAction][caller](actor, resource as BillingResource);
  }

  if ((ACCOUNT_ACTIONS as readonly string[]).includes(action)) {
    return ACCOUNT_POLICY[action as AccountAction][caller](actor, resource as AccountResource);
  }

  return POLICY[action as WorkspaceAction][caller](actor, resource as WorkspaceResource);
}

/**
 * The workspace's lifecycle, not the caller's role, decides whether a content
 * room accepts writes. Archiving is reversible and keeps the content readable,
 * so the same answer serves every surface: the token says read-only, and the
 * room owner enforces it even when the browser ignores what it was told.
 */
export function workspaceReadOnly(resource: WorkspaceResource): boolean {
  return resource.archived;
}
