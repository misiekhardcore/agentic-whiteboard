import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

export const deleteWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; deleted: true },
  WorkspaceRecord
>({
  name: "workspace.delete",
  description:
    "Delete a workspace with its document and canvas; its activity rows stay. This cannot be undone, and archiving keeps the work instead.",
  approval: "always",
  ownerRecordsChange: true,
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.write", workspace) ? workspace : null;
  },
  run: async (context, input, workspace) => {
    const actorUserId =
      context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId;

    await context.workspaces.remove({
      id: workspace.id,
      organizationId: workspace.organizationId,
      actorUserId,
      audit: auditSubjectOf(context, input),
    });

    await Promise.allSettled([
      context.rooms.revoke({
        kind: "doc",
        id: workspace.docRoomId,
        organizationId: workspace.organizationId,
      }),
      context.rooms.revoke({
        kind: "canvas",
        id: workspace.id,
        organizationId: workspace.organizationId,
      }),
    ]);

    return success({ workspaceId: workspace.id, deleted: true as const });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "organization" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" },
  ],
});
