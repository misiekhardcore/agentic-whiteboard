import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const workspaceShareRevoke = defineCapability<
  { workspaceId: string },
  { workspaceId: string; revoked: true },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "workspace_share_revoke",
  description: "Revoke a workspace's public share link; it stays allowed after a downgrade.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace_share", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["workspace_share_revoke"]);
    }

    await context.shares.revoke(workspace.id);

    return success({ workspaceId: workspace.id, revoked: true as const });
  },
  changes: (output) => [{ key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" }],
});
