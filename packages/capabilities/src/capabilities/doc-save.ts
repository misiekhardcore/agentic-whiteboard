import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";
import { refusal, roomRefusal, success } from "../result";

import { authorizeWorkspaceWrite } from "./workspace-write";

export const docSave = defineDocCapability<
  { workspaceId: string },
  { revision: string; workspaceId: string },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "doc.save",
  ports: ["workspaces", "rooms"],
  description: "Persist a workspace document now and return the revision it holds.",
  ownerRecordsChange: true,
  changes: (output) => [{ key: CHANGE_KEYS.workspace(output.workspaceId), scope: "account" }],
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) =>
    context.actor.type === "agent"
      ? AGENT_CALL
      : authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["doc.save"]);

    if (workspaceReadOnly(workspace)) {
      return refusal("read-only", "This workspace is archived and the document refuses writes.");
    }

    try {
      const saved = await context.rooms.save({
        kind: "doc",
        id: workspace.docRoomId,
        accountId: workspace.accountId,
      });

      return success({ revision: saved.revision, workspaceId: workspace.id });
    } catch (error) {
      return roomRefusal(error, "document");
    }
  },
});
