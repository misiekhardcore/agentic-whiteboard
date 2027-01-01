import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import type { WorkspaceAccess } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";
import { authorizedWorkspace } from "../workspace-access";

import { limitReachedRefusal, workspaceLimitFor } from "./workspace-limit";

export const restoreWorkspace = defineCapability<
  { workspaceId: string },
  { workspaceId: string; archived: false },
  WorkspaceAccess
>({
  name: "workspace_restore",
  description:
    "Restore an archived workspace so its document accepts writes again; it takes a workspace slot back.",
  ownerRecordsChange: true,
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "workspace_write"),
  run: async (context, _input, workspace) => {
    const actorUserId = context.actor.userId;

    const limit = await workspaceLimitFor(context, { memberId: context.actor.memberId });

    const outcome = await context.workspaces.restoreWithinLimit({
      id: workspace.id,
      organizationId: workspace.organizationId,
      actorUserId,
      limit: limit.limit,
      audit: auditSubjectOf(context, _input),
    });

    if (outcome.state === "limit-reached") return limitReachedRefusal(limit, outcome.count);

    await Promise.allSettled([
      context.rooms.restore?.({
        kind: "doc",
        id: workspace.docRoomId,
        organizationId: workspace.organizationId,
      }),
      context.rooms.restore?.({
        kind: "canvas",
        id: workspace.canvasRoomId ?? workspace.id,
        organizationId: workspace.organizationId,
      }),
    ]);

    return success({ workspaceId: workspace.id, archived: false as const });
  },
  changes: (output) => [
    { key: CHANGE_KEYS.workspaces, scope: "organization" },
    { key: CHANGE_KEYS.workspace(output.workspaceId), scope: "organization" },
  ],
});
