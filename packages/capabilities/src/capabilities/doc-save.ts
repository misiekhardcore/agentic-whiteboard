import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, roomRefusal, success } from "../result";

import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * Persists the document now and answers the revision it holds. A person's save
 * (Ctrl+S) goes through here, so the room counts whatever the debounce has not
 * counted yet and the snapshot lands immediately. The lifecycle rule is the
 * same one every document write uses: an archived workspace refuses.
 */
export const docSave = defineCapability<
  { workspaceId: string },
  { revision: string },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "doc.save",
  description: "Persist a workspace document now and return the revision it holds.",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ revision: z.string() }),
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

      return success({ revision: saved.revision });
    } catch (error) {
      return roomRefusal(error, "document");
    }
  },
});
