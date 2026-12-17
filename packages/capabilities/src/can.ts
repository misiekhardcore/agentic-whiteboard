import type { Actor, Role } from "@v2/contracts";

type Caller = Actor["type"];

export const WORKSPACE_ACTIONS = ["workspace.read", "workspace.write"] as const;

export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export type WorkspaceResource = {
  organizationId: string;
  archived: boolean;
};

export const ORGANIZATION_ACTIONS = [
  "member.read",
  "member.invite",
  "member.remove",
  "member.changeRole",
  "organization.rename",
  "organization.update",
  "organization.modelConfig.read",
  "organization.modelConfig.write",
] as const;

export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

export const PERSON_ACTIONS = [
  "profile.update",
  "preferences.update",
  "password.change",
  "session.revokeAll",
] as const;

export type PersonAction = (typeof PERSON_ACTIONS)[number];

export type PersonResource = {
  userId: string;
};

export const BILLING_ACTIONS = ["billing.read", "billing.manage"] as const;

export type BillingAction = (typeof BILLING_ACTIONS)[number];

export const THREAD_ACTIONS = ["thread.read", "thread.write"] as const;

export type ThreadAction = (typeof THREAD_ACTIONS)[number];

export type ThreadResource = {
  memberId: string;
};

export const MEDIA_ACTIONS = ["media.read", "media.delete"] as const;

export type MediaAction = (typeof MEDIA_ACTIONS)[number];

export type MediaResource = {
  organizationId: string;
  uploadedByUserId: string;
};

export type BillingResource = {
  ownerType: "person" | "organization";
  ownerId: string;
  role: Role | null;
};

export type OrganizationResource = {
  organizationId: string;
  role: Role;
  targetUserId?: string;
  targetRole?: Role;
  assignedRole?: Role;
};

type Policy = (actor: Actor, resource: WorkspaceResource) => boolean;
type OrganizationPolicy = (actor: Actor, resource: OrganizationResource) => boolean;
type PersonPolicy = (actor: Actor, resource: PersonResource) => boolean;
type BillingPolicy = (actor: Actor, resource: BillingResource) => boolean;
type ThreadPolicy = (actor: Actor, resource: ThreadResource) => boolean;
type MediaPolicy = (actor: Actor, resource: MediaResource) => boolean;

const POLICY: Record<WorkspaceAction, Record<Caller, Policy>> = {
  "workspace.read": {
    user: (actor, resource) => actor.organizationId === resource.organizationId,
    agent: (actor, resource) => actor.organizationId === resource.organizationId,
  },
  "workspace.write": {
    user: (actor, resource) => actor.organizationId === resource.organizationId,
    agent: (actor, resource) => actor.organizationId === resource.organizationId,
  },
};

function manager(role: Role): boolean {
  return role === "owner" || role === "admin";
}

const ORGANIZATION_POLICY: Record<OrganizationAction, Record<Caller, OrganizationPolicy>> = {
  "member.read": {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  "member.invite": {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  "member.remove": {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner"),
    agent: () => false,
  },
  "member.changeRole": {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner") &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  "organization.rename": {
    user: (_actor, resource) => resource.role === "owner",
    agent: () => false,
  },
  "organization.update": {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  "organization.modelConfig.read": {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  "organization.modelConfig.write": {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
};

const PERSON_POLICY: Record<PersonAction, Record<Caller, PersonPolicy>> = {
  "profile.update": {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  "preferences.update": {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  "password.change": {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  "session.revokeAll": {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
};

const BILLING_POLICY: Record<BillingAction, Record<Caller, BillingPolicy>> = {
  "billing.read": {
    user: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null,
    agent: () => false,
  },
  "billing.manage": {
    user: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null && manager(resource.role),
    agent: () => false,
  },
};

const THREAD_POLICY: Record<ThreadAction, Record<Caller, ThreadPolicy>> = {
  "thread.read": {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: () => false,
  },
  "thread.write": {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: (actor, resource) => actor.type === "agent" && actor.memberId === resource.memberId,
  },
};

const MEDIA_POLICY: Record<MediaAction, Record<Caller, MediaPolicy>> = {
  "media.read": {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId ||
      (actor.type === "user" && actor.userId === resource.uploadedByUserId),
    agent: (actor, resource) => actor.organizationId === resource.organizationId,
  },
  "media.delete": {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.uploadedByUserId,
    agent: () => false,
  },
};

export function can(actor: Actor, action: WorkspaceAction, resource: WorkspaceResource): boolean;
export function can(actor: Actor, action: MediaAction, resource: MediaResource): boolean;
export function can(
  actor: Actor,
  action: OrganizationAction,
  resource: OrganizationResource,
): boolean;
export function can(actor: Actor, action: BillingAction, resource: BillingResource): boolean;
export function can(actor: Actor, action: ThreadAction, resource: ThreadResource): boolean;
export function can(actor: Actor, action: PersonAction, resource: PersonResource): boolean;
export function can(
  actor: Actor,
  action:
    | WorkspaceAction
    | OrganizationAction
    | BillingAction
    | ThreadAction
    | MediaAction
    | PersonAction,
  resource:
    | WorkspaceResource
    | OrganizationResource
    | BillingResource
    | ThreadResource
    | MediaResource
    | PersonResource,
): boolean {
  const caller = actor.type;

  if ((PERSON_ACTIONS as readonly string[]).includes(action)) {
    return PERSON_POLICY[action as PersonAction][caller](actor, resource as PersonResource);
  }

  if ((MEDIA_ACTIONS as readonly string[]).includes(action)) {
    return MEDIA_POLICY[action as MediaAction][caller](actor, resource as MediaResource);
  }

  if ((THREAD_ACTIONS as readonly string[]).includes(action)) {
    return THREAD_POLICY[action as ThreadAction][caller](actor, resource as ThreadResource);
  }

  if ((BILLING_ACTIONS as readonly string[]).includes(action)) {
    return BILLING_POLICY[action as BillingAction][caller](actor, resource as BillingResource);
  }

  if ((ORGANIZATION_ACTIONS as readonly string[]).includes(action)) {
    return ORGANIZATION_POLICY[action as OrganizationAction][caller](
      actor,
      resource as OrganizationResource,
    );
  }

  return POLICY[action as WorkspaceAction][caller](actor, resource as WorkspaceResource);
}

export function workspaceReadOnly(resource: WorkspaceResource): boolean {
  return resource.archived;
}
