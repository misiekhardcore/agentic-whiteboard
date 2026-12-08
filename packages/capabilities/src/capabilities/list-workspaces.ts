import { WORKSPACE_STATUSES, WORKSPACE_SURFACES } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceSummaryRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

const summarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(WORKSPACE_STATUSES),
  surfaces: z.array(z.enum(WORKSPACE_SURFACES)),
  lastActivityAt: z.string(),
  touchedBy: z.string().nullable(),
});

export const listWorkspaces = defineCapability<
  { includeArchived?: boolean },
  { workspaces: WorkspaceSummaryRecord[] },
  { accountId: string }
>({
  name: "workspace.list",
  description: "List the active account's workspaces, newest first; archived need includeArchived.",
  effect: "read",
  callers: ["human", "agent"],
  input: z.object({ includeArchived: z.boolean().optional() }),
  output: z.object({ workspaces: z.array(summarySchema) }),
  authorize: (context) => {
    const resource = { accountId: context.actor.accountId, archived: false };
    return can(context.actor, "workspace.read", resource)
      ? { accountId: resource.accountId }
      : null;
  },
  run: async (context, input, scope) => {
    const workspaces = await context.workspaces.listForAccount(scope.accountId, {
      includeArchived: input.includeArchived === true,
    });

    return success({ workspaces: newestActivityFirst(workspaces) });
  },
});

function newestActivityFirst(workspaces: WorkspaceSummaryRecord[]): WorkspaceSummaryRecord[] {
  return [...workspaces].sort(
    (left, right) => Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt),
  );
}
