import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

/**
 * One connection attempt to a workspace's document room. Authorization and the
 * read-only answer are decided here, once, and the app signs them into the
 * token; the room owner verifies the claims and enforces read-only itself. The
 * browser never gets to choose either.
 */
export const docConnection = defineCapability<
  { workspaceId: string },
  { documentName: string; readOnly: boolean },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "doc.connection",
  description: "Authorize one connection attempt to a workspace's document room.",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ documentName: z.string(), readOnly: z.boolean() }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.read", workspace) ? workspace : null;
  },
  run: (_context, _input, workspace) =>
    workspace === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["doc.connection"])
      : success({
          documentName: workspace.docRoomId,
          readOnly: workspaceReadOnly(workspace),
        }),
});
