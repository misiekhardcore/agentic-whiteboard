import { workspaceReadOnly } from "@v2/contracts";
import type { WorkspacePermission } from "@v2/contracts";

export type ContentAccess =
  | {
      kind: "workspace";
      workspaceId: string;
      permission: WorkspacePermission;
      archived: boolean;
    }
  | { kind: "share"; workspaceId: string; token: string };

export function contentPermission(access: ContentAccess): WorkspacePermission {
  return access.kind === "share" ? "view" : access.permission;
}

export function contentReadOnly(access: ContentAccess): boolean {
  return workspaceReadOnly({
    permission: contentPermission(access),
    archived: access.kind === "workspace" && access.archived,
  });
}

export function workspaceMediaUrl(mediaId: string): string {
  return `/api/media/${encodeURIComponent(mediaId)}`;
}

export function contentMediaUrl(access: ContentAccess, mediaId: string): string {
  if (access.kind === "share") {
    return `/api/share/${encodeURIComponent(access.token)}/media/${encodeURIComponent(mediaId)}`;
  }

  return workspaceMediaUrl(mediaId);
}
