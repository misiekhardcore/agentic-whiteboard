import { CHANGE_KEYS, WORKSPACE_STATUSES } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { NewWorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

/** What a blank create is called when the person gives no name. */
export const DEFAULT_WORKSPACE_NAME = "Untitled workspace";

/** The longest name a workspace can carry through the create form. */
export const WORKSPACE_NAME_MAX = 120;

/**
 * Creates a blank workspace in the actor's account and answers the row it
 * wrote. It exists so the product is usable without an agent; the conversion
 * run has its own path and the agent is deliberately not a caller here.
 *
 * A blank workspace is its name, stage and creator. Its document room belongs
 * to the room owner and is opened on the first visit, so creating one does not
 * impersonate a socket.
 */
export const createWorkspace = defineCapability<
  { name?: string },
  { workspace: NewWorkspaceRecord },
  { accountId: string }
>({
  name: "workspace.create",
  description:
    "Create a blank workspace in the person's active account with the given name, or the default name when none is given.",
  effect: "write",
  callers: ["human"],
  tool: {
    kind: "not-a-tool",
    reason:
      "Creating work stays a person's decision in this slice; the agent is given no workspace write.",
  },
  input: z.object({ name: z.string().trim().max(WORKSPACE_NAME_MAX).optional() }),
  output: z.object({
    workspace: z.object({
      id: z.string(),
      name: z.string(),
      status: z.enum(WORKSPACE_STATUSES),
    }),
  }),
  authorize: (context) => {
    const resource = { accountId: context.actor.accountId, archived: false };
    return can(context.actor, "workspace.write", resource)
      ? { accountId: resource.accountId }
      : null;
  },
  run: async (context, input, scope) => {
    const name =
      input.name === undefined || input.name === "" ? DEFAULT_WORKSPACE_NAME : input.name;

    const workspace = await context.workspaces.create({
      accountId: scope.accountId,
      name,
      createdBy: context.actor.type === "user" ? context.actor.userId : null,
    });

    return success({ workspace });
  },
  changes: () => [{ key: CHANGE_KEYS.workspaces, scope: "account" }],
});
