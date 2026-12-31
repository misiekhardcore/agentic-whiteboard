import type { WorkspacePermission } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { workspaceReadOnly } from "../can";
import type { WorkspaceAccess } from "../context";
import { defineDocCapability } from "../define";
import { refusal, success } from "../result";
import { authorizedWorkspace } from "../workspace-access";

export const docConnection = defineDocCapability<
  { workspaceId: string },
  { documentName: string; readOnly: boolean; permission: WorkspacePermission },
  WorkspaceAccess | typeof AGENT_CALL
>({
  name: "doc_connection",
  description: "Authorize one connection attempt to a workspace's document room.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) =>
    context.actor.type === "agent"
      ? AGENT_CALL
      : authorizedWorkspace(context, input.workspaceId, "workspace_read"),
  run: (_context, _input, workspace) =>
    workspace === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["doc_connection"])
      : success({
          documentName: workspace.docRoomId,
          readOnly: workspaceReadOnly(workspace),
          permission: workspace.permission,
        }),
});
