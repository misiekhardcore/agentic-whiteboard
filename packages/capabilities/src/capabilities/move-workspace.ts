import { CHANGE_KEYS, WORKSPACE_STATUSES } from "@v2/contracts";
import type { WorkspaceStatus } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import { workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { authorizeWorkspaceWrite } from "./workspace-write";

export const moveWorkspace = defineCapability<
  { workspaceId: string; status: WorkspaceStatus; previousId?: string; nextId?: string },
  { workspaceId: string; status: WorkspaceStatus; position: number },
  WorkspaceRecord
>({
  name: "workspace.move",
  ports: ["workspaces"],
  description:
    "Move a workspace to a stage, placed between the two cards named; a drop inside one column only reorders it.",
  input: z.object({
    workspaceId: z.string().min(1),
    status: z.enum(WORKSPACE_STATUSES),
    previousId: z.string().min(1).optional(),
    nextId: z.string().min(1).optional(),
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    if (workspaceReadOnly(workspace)) {
      return refusal("read-only", "This workspace is archived, so its card cannot move.", {
        hint: "Restore the workspace before you move it.",
      });
    }

    const moved = await context.workspaces.move({
      id: workspace.id,
      accountId: workspace.accountId,
      status: input.status,
      previousId: input.previousId ?? null,
      nextId: input.nextId ?? null,
      actorUserId:
        context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId,
      audit: auditSubjectOf(context, input),
    });

    return success({ workspaceId: moved.id, status: moved.status, position: moved.position });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "account" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" },
  ],
});
