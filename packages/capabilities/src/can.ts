import type { Actor, Caller, Role } from "@v2/contracts";

export const WORKSPACE_ACTIONS = ["workspace.read", "workspace.write"] as const;

export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export type WorkspaceResource = {
  accountId: string;
  archived: boolean;
};

export const ACCOUNT_ACTIONS = [
  "member.read",
  "member.invite",
  "member.remove",
  "member.changeRole",
  "organization.rename",
] as const;

export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

export const BILLING_ACTIONS = ["billing.read", "billing.manage"] as const;

export type BillingAction = (typeof BILLING_ACTIONS)[number];

export type BillingResource = {
  ownerType: "person" | "organization";
  ownerId: string;
  role: Role | null;
};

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
  const caller: Caller = actor.type === "user" ? "human" : "agent";

  if ((BILLING_ACTIONS as readonly string[]).includes(action)) {
    return BILLING_POLICY[action as BillingAction][caller](actor, resource as BillingResource);
  }

  if ((ACCOUNT_ACTIONS as readonly string[]).includes(action)) {
    return ACCOUNT_POLICY[action as AccountAction][caller](actor, resource as AccountResource);
  }

  return POLICY[action as WorkspaceAction][caller](actor, resource as WorkspaceResource);
}

export function workspaceReadOnly(resource: WorkspaceResource): boolean {
  return resource.archived;
}
