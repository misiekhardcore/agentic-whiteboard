import { RoomOwnerError } from "@v2/contracts";
import type { WorkspacePermission } from "@v2/contracts";
import { z } from "zod";

import { can, workspacePermission, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

function isRoomUnavailable(error: unknown): boolean {
  return (
    error instanceof RoomOwnerError && (error.code === "not-found" || error.code === "unavailable")
  );
}

export const readWorkspace = defineCapability<
  { workspaceId: string },
  { title: string; revision: string | null; readOnly: boolean; permission: WorkspacePermission },
  WorkspaceRecord
>({
  name: "workspace_read",
  description: "Read a workspace's name, document revision and read-only state.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;
    return can(context.actor, "workspace_read", workspace) ? workspace : null;
  },
  run: async (context, _input, workspace) => {
    let revision: string | null;
    try {
      const snapshot = await context.rooms.snapshot({
        kind: "doc",
        id: workspace.docRoomId,
        organizationId: workspace.organizationId,
      });
      revision = snapshot.revision;
    } catch (error) {
      if (!isRoomUnavailable(error)) {
        console.error(
          "[workspace] the room owner failed unexpectedly while reading the workspace",
          error,
        );
        throw error;
      }
      revision = null;
    }

    return success({
      title: workspace.name,
      revision,
      readOnly: workspaceReadOnly(workspace),
      permission: workspacePermission(workspace),
    });
  },
});
