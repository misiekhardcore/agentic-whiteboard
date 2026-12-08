import { z } from "zod";

import { can, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

export const readWorkspace = defineCapability<
  { workspaceId: string },
  { title: string; revision: string | null; readOnly: boolean },
  WorkspaceRecord
>({
  name: "workspace.read",
  description: "Read a workspace's name, document revision and read-only state.",
  effect: "read",
  callers: ["human", "agent"],
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({
    title: z.string(),
    revision: z.string().nullable(),
    readOnly: z.boolean(),
  }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace.read", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    const revision = await context.rooms
      .snapshot({
        kind: "doc",
        id: workspace.docRoomId,
        accountId: workspace.accountId,
      })
      .then((snapshot) => snapshot.revision)
      .catch(() => null);

    return success({
      title: workspace.name,
      revision,
      readOnly: workspaceReadOnly(workspace),
    });
  },
});
