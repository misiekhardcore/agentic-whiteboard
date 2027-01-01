import type { Actor, Role, WorkspacePermission } from "@v2/contracts";
import { workspacePermissionSatisfies } from "@v2/contracts";

type Caller = Actor["type"];

export type SharePrincipal = {
  type: "share";
  organizationId: string;
};

export type Principal = Actor | SharePrincipal;

export const WORKSPACE_ACTIONS = ["workspace_read", "workspace_share", "workspace_write"] as const;

export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export const DOC_ACTIONS = ["doc_read", "doc_write"] as const;

export const CANVAS_ACTIONS = ["canvas_read", "canvas_write"] as const;

export const CONTENT_ACTIONS = [...DOC_ACTIONS, ...CANVAS_ACTIONS] as const;

export type ContentAction = (typeof CONTENT_ACTIONS)[number];

export type WorkspaceResource = {
  organizationId: string;
  archived: boolean;
  permission: WorkspacePermission;
};

export const ORGANIZATION_ACTIONS = [
  "member_read",
  "member_invite",
  "member_remove",
  "member_changeRole",
  "organization_rename",
  "organization_update",
  "organization_secret_read",
  "organization_secret_write",
] as const;

export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

export const PERSON_ACTIONS = [
  "profile_update",
  "preferences_update",
  "password_change",
  "session_revokeAll",
] as const;

export type PersonAction = (typeof PERSON_ACTIONS)[number];

export type PersonResource = {
  userId: string;
};

export const BILLING_ACTIONS = ["billing_read", "billing_manage"] as const;

export type BillingAction = (typeof BILLING_ACTIONS)[number];

export const THREAD_ACTIONS = ["thread_read", "thread_write"] as const;

export type ThreadAction = (typeof THREAD_ACTIONS)[number];

export type ThreadResource = {
  memberId: string;
};

export const MEDIA_ACTIONS = ["media_read", "media_delete"] as const;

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

type WorkspacePolicy = (principal: Principal, resource: WorkspaceResource) => boolean;
type Policy<Resource> = (actor: Actor, resource: Resource) => boolean;

function workspacePermissionPolicy(required: WorkspacePermission): WorkspacePolicy {
  return (principal, resource) =>
    principal.organizationId === resource.organizationId &&
    workspacePermissionSatisfies(
      principal.type === "share" ? "view" : resource.permission,
      required,
    );
}

const WORKSPACE_POLICY: Record<WorkspaceAction, WorkspacePolicy> = {
  workspace_read: workspacePermissionPolicy("view"),
  workspace_share: workspacePermissionPolicy("share"),
  workspace_write: workspacePermissionPolicy("edit"),
};

const CONTENT_POLICY: Record<ContentAction, WorkspacePolicy> = {
  doc_read: workspacePermissionPolicy("view"),
  doc_write: workspacePermissionPolicy("edit"),
  canvas_read: workspacePermissionPolicy("view"),
  canvas_write: workspacePermissionPolicy("edit"),
};

function manager(role: Role): boolean {
  return role === "owner" || role === "admin";
}

const ORGANIZATION_POLICY: Record<
  OrganizationAction,
  Record<Caller, Policy<OrganizationResource>>
> = {
  member_read: {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  member_invite: {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  member_remove: {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner"),
    agent: () => false,
  },
  member_changeRole: {
    user: (actor, resource) =>
      actor.type === "user" &&
      manager(resource.role) &&
      resource.targetUserId !== actor.userId &&
      !(resource.targetRole === "owner" && resource.role !== "owner") &&
      (resource.assignedRole !== "owner" || resource.role === "owner"),
    agent: () => false,
  },
  organization_rename: {
    user: (_actor, resource) => resource.role === "owner",
    agent: () => false,
  },
  organization_update: {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  organization_secret_read: {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
  organization_secret_write: {
    user: (actor, resource) => actor.type === "user" && manager(resource.role),
    agent: () => false,
  },
};

const PERSON_POLICY: Record<PersonAction, Record<Caller, Policy<PersonResource>>> = {
  profile_update: {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  preferences_update: {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  password_change: {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
  session_revokeAll: {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.userId,
    agent: () => false,
  },
};

const BILLING_POLICY: Record<BillingAction, Record<Caller, Policy<BillingResource>>> = {
  billing_read: {
    user: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null,
    agent: () => false,
  },
  billing_manage: {
    user: (actor, resource) =>
      resource.ownerType === "person"
        ? actor.type === "user" && actor.userId === resource.ownerId
        : resource.role !== null && manager(resource.role),
    agent: () => false,
  },
};

const THREAD_POLICY: Record<ThreadAction, Record<Caller, Policy<ThreadResource>>> = {
  thread_read: {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: () => false,
  },
  thread_write: {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: (actor, resource) => actor.type === "agent" && actor.memberId === resource.memberId,
  },
};

const MEDIA_POLICY: Record<MediaAction, Record<Caller, Policy<MediaResource>>> = {
  media_read: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId ||
      (actor.type === "user" && actor.userId === resource.uploadedByUserId),
    agent: (actor, resource) => actor.organizationId === resource.organizationId,
  },
  media_delete: {
    user: (actor, resource) => actor.type === "user" && actor.userId === resource.uploadedByUserId,
    agent: () => false,
  },
};

export function can(
  principal: Principal,
  action: WorkspaceAction | ContentAction,
  resource: WorkspaceResource,
): boolean;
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
  principal: Principal,
  action:
    | WorkspaceAction
    | ContentAction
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
  if ((CONTENT_ACTIONS as readonly string[]).includes(action)) {
    return CONTENT_POLICY[action as ContentAction](principal, resource as WorkspaceResource);
  }

  if ((WORKSPACE_ACTIONS as readonly string[]).includes(action)) {
    return WORKSPACE_POLICY[action as WorkspaceAction](principal, resource as WorkspaceResource);
  }

  if (principal.type === "share") return false;

  const actor = principal;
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

  return ORGANIZATION_POLICY[action as OrganizationAction][caller](
    actor,
    resource as OrganizationResource,
  );
}
