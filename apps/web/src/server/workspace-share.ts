import { getDependencies } from "./dependencies";

import { routes } from "@/src/routes";

export type WorkspaceShareLink = {
  path: string;
  createdBy: string | null;
  createdAt: string;
};

export function shareLinkView(link: {
  token: string;
  createdBy: string | null;
  createdAt: string;
}): WorkspaceShareLink {
  return {
    path: routes.share(link.token),
    createdBy: link.createdBy,
    createdAt: link.createdAt,
  };
}

export async function loadWorkspaceShare(workspaceId: string): Promise<WorkspaceShareLink | null> {
  const shares = getDependencies().shares;
  if (shares === undefined) return null;

  const link = await shares.find(workspaceId);
  if (link === null) return null;

  return shareLinkView(link);
}
