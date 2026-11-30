import { CHANGE_KEYS, WORKSPACE_STATUSES, WORKSPACE_SURFACES } from "@v2/contracts";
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

/**
 * The workspaces index: every workspace of the actor's account, with the facts
 * a card shows. The account comes from the authorized scope, never from the
 * input, so a caller cannot ask for somebody else's list.
 *
 * Ordering is a domain rule, not a property of a query: the newest activity
 * first, so the index and the board cannot disagree about what "recent" means.
 * The capability declares the dataset it reads so the live-update slice has one
 * fact to publish when a workspace changes.
 */
export const listWorkspaces = defineCapability<
  { includeArchived?: boolean },
  { workspaces: WorkspaceSummaryRecord[] },
  { accountId: string }
>({
  name: "workspace.list",
  description:
    "List the workspaces of the person's active account, newest activity first, with each workspace's stage, surfaces, preview and who touched it most recently. Archived workspaces are left out unless `includeArchived` is true.",
  effect: "read",
  callers: ["human", "agent"],
  tool: {
    kind: "not-a-tool",
    reason:
      "A run is scoped to one workspace; listing the account's board is not a run operation yet.",
  },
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
  changes: () => [{ key: CHANGE_KEYS.workspaces, scope: "account" }],
});

function newestActivityFirst(workspaces: WorkspaceSummaryRecord[]): WorkspaceSummaryRecord[] {
  return [...workspaces].sort(
    (left, right) => Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt),
  );
}
