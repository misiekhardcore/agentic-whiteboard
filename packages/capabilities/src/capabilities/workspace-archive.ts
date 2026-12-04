import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

/**
 * Archiving closes every open editor on the workspace, so an agent's call parks
 * for a person even though it can be undone. A person's own click is their
 * decision and lands immediately; the gate is a property of the agent's call,
 * never of the capability's callers.
 */
export const archiveWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; archived: true },
  WorkspaceRecord
>({
  name: "workspace.archive",
  description:
    "Archive a workspace: its document becomes read-only and it leaves the active workspace list.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  approval: "always",
  approvalCard: (_context, _input, workspace) => ({
    title: "Archive workspace",
    target: workspace.name,
    consequence:
      "Everyone editing this workspace will be moved to read-only. The document stays readable, and restoring the workspace brings editing back.",
  }),
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ workspaceId: z.string(), archived: z.literal(true) }),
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
    });

    return success({ workspaceId: workspace.id, archived: true as const });
  },
  verify: async (context, input) => {
    const after = await context.workspaces.findById(input.workspaceId);

    return after?.archived === true
      ? { ok: true }
      : { ok: false, error: "The workspace is still listed as active after archiving." };
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "account" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" },
  ],
});
