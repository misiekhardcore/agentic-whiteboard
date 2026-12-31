import type { ContentAccess } from "./access";

import { apiClient } from "@/src/api/client";

export function docTokenRequest(access: ContentAccess): () => Promise<Response> {
  let request: () => Promise<Response>;

  if (access.kind === "share") {
    const token = encodeURIComponent(access.token);
    request = () =>
      apiClient().api.share[":token"].doc.token.$get(
        { param: { token } },
        { init: { cache: "no-store" } },
      );
  } else {
    const workspaceId = encodeURIComponent(access.workspaceId);
    request = () =>
      apiClient().api.doc[":workspaceId"].token.$get(
        { param: { workspaceId } },
        { init: { cache: "no-store" } },
      );
  }

  return request;
}

export function canvasTokenRequest(access: ContentAccess): () => Promise<Response> {
  let request: () => Promise<Response>;

  if (access.kind === "share") {
    const token = encodeURIComponent(access.token);
    request = () =>
      apiClient().api.share[":token"].canvas.token.$get(
        { param: { token } },
        { init: { cache: "no-store" } },
      );
  } else {
    const workspaceId = encodeURIComponent(access.workspaceId);
    request = () =>
      apiClient().api.workspaces[":workspaceId"].canvas.token.$get(
        { param: { workspaceId } },
        { init: { cache: "no-store" } },
      );
  }

  return request;
}
