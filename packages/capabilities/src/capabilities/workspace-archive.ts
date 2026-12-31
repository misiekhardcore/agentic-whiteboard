import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import type { WorkspaceAccess } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";
import { authorizedWorkspace } from "../workspace-access";

export const archiveWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; archived: true },
  WorkspaceAccess
>({
  name: "workspace_archive",
  description: "Archive a workspace; its document becomes read-only.",
  approval: "always",
  ownerRecordsChange: true,
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "workspace_write"),
  run: async (context, _input, workspace) => {
    await context.workspaces.setArchived({
      id: workspace.id,
      archived: true,
      actorUserId: context.actor.userId,
      audit: auditSubjectOf(context, _input),
    });

    await Promise.allSettled([
      context.rooms.revoke({
        kind: "doc",
        id: workspace.docRoomId,
        organizationId: workspace.organizationId,
      }),
      context.rooms.revoke({
        kind: "canvas",
        id: workspace.canvasRoomId ?? workspace.id,
        organizationId: workspace.organizationId,
      }),
    ]);

    return success({ workspaceId: workspace.id, archived: true as const });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "organization" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" },
  ],
});
