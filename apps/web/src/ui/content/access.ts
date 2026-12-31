export type ContentAccess =
  | { kind: "workspace"; workspaceId: string; readOnly: boolean }
  | { kind: "share"; workspaceId: string; token: string };

export function contentReadOnly(access: ContentAccess): boolean {
  return access.kind === "share" || access.readOnly;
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
