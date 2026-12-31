import type { Actor, Role, WorkspacePermission } from "@v2/contracts";
import { workspacePermissionSatisfies } from "@v2/contracts";

type Caller = Actor["type"];

export const WORKSPACE_ACTIONS = ["workspace_read", "workspace_share", "workspace_write"] as const;

export type WorkspaceAction = (typeof WORKSPACE_ACTIONS)[number];

export const DOC_ACTIONS = ["doc_read", "doc_write"] as const;

export type DocAction = (typeof DOC_ACTIONS)[number];

export const CANVAS_ACTIONS = ["canvas_read", "canvas_write"] as const;

export type CanvasAction = (typeof CANVAS_ACTIONS)[number];

export const CONTENT_ACTIONS = [...DOC_ACTIONS, ...CANVAS_ACTIONS] as const;

export type ContentAction = (typeof CONTENT_ACTIONS)[number];

export type WorkspaceResource = {
  organizationId: string;
  archived: boolean;
  permission: WorkspacePermission;
};

export type ContentResource = WorkspaceResource;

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

type Policy = (actor: Actor, resource: WorkspaceResource) => boolean;
type ContentPolicy = (actor: Actor, resource: ContentResource) => boolean;
type OrganizationPolicy = (actor: Actor, resource: OrganizationResource) => boolean;
type PersonPolicy = (actor: Actor, resource: PersonResource) => boolean;
type BillingPolicy = (actor: Actor, resource: BillingResource) => boolean;
type ThreadPolicy = (actor: Actor, resource: ThreadResource) => boolean;
type MediaPolicy = (actor: Actor, resource: MediaResource) => boolean;

const POLICY: Record<WorkspaceAction, Record<Caller, Policy>> = {
  workspace_read: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
  },
  workspace_share: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "share"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "share"),
  },
  workspace_write: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
  },
};

const CONTENT_POLICY: Record<ContentAction, Record<Caller, ContentPolicy>> = {
  doc_read: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
  },
  doc_write: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
  },
  canvas_read: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "view"),
  },
  canvas_write: {
    user: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
    agent: (actor, resource) =>
      actor.organizationId === resource.organizationId &&
      workspacePermissionSatisfies(resource.permission, "edit"),
  },
};

function manager(role: Role): boolean {
  return role === "owner" || role === "admin";
}

const ORGANIZATION_POLICY: Record<OrganizationAction, Record<Caller, OrganizationPolicy>> = {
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

const PERSON_POLICY: Record<PersonAction, Record<Caller, PersonPolicy>> = {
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

const BILLING_POLICY: Record<BillingAction, Record<Caller, BillingPolicy>> = {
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

const THREAD_POLICY: Record<ThreadAction, Record<Caller, ThreadPolicy>> = {
  thread_read: {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: () => false,
  },
  thread_write: {
    user: (actor, resource) => actor.type === "user" && actor.memberId === resource.memberId,
    agent: (actor, resource) => actor.type === "agent" && actor.memberId === resource.memberId,
  },
};

const MEDIA_POLICY: Record<MediaAction, Record<Caller, MediaPolicy>> = {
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

export function can(actor: Actor, action: WorkspaceAction, resource: WorkspaceResource): boolean;
export function can(actor: Actor, action: ContentAction, resource: ContentResource): boolean;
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
  const caller = actor.type;

  if ((PERSON_ACTIONS as readonly string[]).includes(action)) {
    return PERSON_POLICY[action as PersonAction][caller](actor, resource as PersonResource);
  }

  if ((MEDIA_ACTIONS as readonly string[]).includes(action)) {
    return MEDIA_POLICY[action as MediaAction][caller](actor, resource as MediaResource);
  }

  if ((CONTENT_ACTIONS as readonly string[]).includes(action)) {
    return CONTENT_POLICY[action as ContentAction][caller](actor, resource as ContentResource);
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
  return resource.archived || resource.permission !== "edit";
}
