import { CHANGE_KEYS, WORKSPACE_STATUSES } from "@v2/contracts";
import type { WorkspaceStatus } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import type { WorkspaceAccess } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";
import { authorizedWorkspace } from "../workspace-access";

export const moveWorkspace = defineCapability<
  {
    workspaceId: string;
    status: WorkspaceStatus;
    previousId?: string | null;
    nextId?: string | null;
  },
  { workspaceId: string; status: WorkspaceStatus; position: number },
  WorkspaceAccess
>({
  name: "workspace_move",
  description:
    "Move a workspace to a stage, placed between the two cards named; a drop inside one column only reorders it.",
  input: z.object({
    workspaceId: z.string().min(1),
    status: z.enum(WORKSPACE_STATUSES),
    previousId: z.string().min(1).nullable().optional(),
    nextId: z.string().min(1).nullable().optional(),
  }),
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "workspace_write"),
  run: async (context, input, workspace) => {
    if (workspace.archived) {
      return refusal("read-only", "This workspace is archived, so its card cannot move.", {
        hint: "Restore the workspace before you move it.",
      });
    }

    const moved = await context.workspaces.move({
      id: workspace.id,
      organizationId: workspace.organizationId,
      status: input.status,
      previousId: input.previousId ?? null,
      nextId: input.nextId ?? null,
      actorUserId: context.actor.userId,
      audit: auditSubjectOf(context, input),
    });

    return success({ workspaceId: moved.id, status: moved.status, position: moved.position });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "organization" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" },
  ],
});
