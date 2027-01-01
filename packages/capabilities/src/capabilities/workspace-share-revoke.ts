import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceAccess } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";
import { authorizedWorkspace } from "../workspace-access";

export const workspaceShareRevoke = defineCapability<
  { workspaceId: string },
  { workspaceId: string; revoked: true },
  WorkspaceAccess | typeof AGENT_CALL
>({
  name: "workspace_share_revoke",
  description: "Revoke a workspace's public share link; it stays allowed after a downgrade.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) =>
    context.actor.type === "agent"
      ? AGENT_CALL
      : authorizedWorkspace(context, input.workspaceId, "workspace_share"),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["workspace_share_revoke"]);
    }

    await context.shares.revoke(workspace.id);

    return success({ workspaceId: workspace.id, revoked: true as const });
  },
  changes: (output) => [{ key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" }],
});
