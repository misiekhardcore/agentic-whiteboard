import { CHANGE_KEYS, WORKSPACE_STATUSES } from "@v2/contracts";
import type { WorkspaceStatus } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

import { WORKSPACE_DESCRIPTION_MAX, WORKSPACE_NAME_MAX } from "./workspace-fields";
import { authorizeWorkspaceWrite } from "./workspace-write";

export const updateWorkspace = defineCapability<
  {
    workspaceId: string;
    name?: string;
    description?: string | null;
    status?: WorkspaceStatus;
  },
  { workspaceId: string; name: string; description: string | null; status: WorkspaceStatus },
  WorkspaceRecord
>({
  name: "workspace.update",
  ports: ["workspaces"],
  description: "Change a workspace's name, description or stage; fields left out keep their value.",
  ownerRecordsChange: true,
  input: z.object({
    workspaceId: z.string().min(1),
    name: z.string().trim().min(1).max(WORKSPACE_NAME_MAX).optional(),
    description: z.string().trim().max(WORKSPACE_DESCRIPTION_MAX).nullable().optional(),
    status: z.enum(WORKSPACE_STATUSES).optional(),
  }),
  authorize: async (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    if (input.name === undefined && input.description === undefined && input.status === undefined) {
      return refusal("invalid-input", "Name a field to change: name, description or status.");
    }

    const updated = await context.workspaces.update({
      id: workspace.id,
      name: input.name,
      description: input.description === "" ? null : input.description,
      status: input.status,
      actorUserId:
        context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId,
      audit: auditSubjectOf(context, input),
    });

    return success({
      workspaceId: updated.id,
      name: updated.name,
      description: updated.description,
      status: updated.status,
    });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "account" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" },
  ],
});
