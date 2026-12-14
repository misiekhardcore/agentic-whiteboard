import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

export const archiveWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; archived: true },
  WorkspaceRecord
>({
  name: "workspace.archive",
  ports: ["workspaces", "rooms"],
  description: "Archive a workspace; its document becomes read-only.",
  approval: "always",
  ownerRecordsChange: true,
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.write", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    await context.workspaces.setArchived({
      id: workspace.id,
      archived: true,
      actorUserId:
        context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId,
      audit: auditSubjectOf(context, _input),
    });

    await Promise.allSettled([
      context.rooms.revoke({
        kind: "doc",
        id: workspace.docRoomId,
        accountId: workspace.accountId,
      }),
      context.rooms.revoke({
        kind: "canvas",
        id: workspace.canvasRoomId ?? workspace.id,
        accountId: workspace.accountId,
      }),
    ]);

    return success({ workspaceId: workspace.id, archived: true as const });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "account" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" },
  ],
});
