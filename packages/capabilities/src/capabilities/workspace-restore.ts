import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

export const restoreWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; archived: false },
  WorkspaceRecord
>({
  name: "workspace.restore",
  description: "Restore an archived workspace so its document accepts writes again.",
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
      archived: false,
      actorUserId:
        context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId,
      audit: auditSubjectOf(context, _input),
    });

    return success({ workspaceId: workspace.id, archived: false as const });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "account" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" },
  ],
});
