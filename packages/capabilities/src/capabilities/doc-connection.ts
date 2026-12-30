import type { WorkspacePermission } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can, workspacePermission, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";
import { refusal, success } from "../result";

export const docConnection = defineDocCapability<
  { workspaceId: string },
  { documentName: string; readOnly: boolean; permission: WorkspacePermission },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "doc_connection",
  description: "Authorize one connection attempt to a workspace's document room.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace_read", workspace) ? workspace : null;
  },
  run: (_context, _input, workspace) =>
    workspace === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["doc_connection"])
      : success({
          documentName: workspace.docRoomId,
          readOnly: workspaceReadOnly(workspace),
          permission: workspacePermission(workspace),
        }),
});
