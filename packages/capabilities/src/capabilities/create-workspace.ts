import { CHANGE_KEYS, WORKSPACE_STATUSES } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { NewWorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const DEFAULT_WORKSPACE_NAME = "Untitled workspace";

export const WORKSPACE_NAME_MAX = 120;

export const createWorkspace = defineCapability<
  { name?: string },
  { workspace: Pick<NewWorkspaceRecord, "id" | "name" | "status"> },
  { accountId: string } | typeof AGENT_CALL
>({
  name: "workspace.create",
  description:
    "Create a blank workspace in the person's active account with the given name, or the default name when none is given.",
  input: z.object({ name: z.string().trim().max(WORKSPACE_NAME_MAX).optional() }),
  output: z.object({
    workspace: z.object({
      id: z.string(),
      name: z.string(),
      status: z.enum(WORKSPACE_STATUSES),
    }),
  }),
  authorize: (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const resource = { accountId: context.actor.accountId, archived: false };
    return can(context.actor, "workspace.write", resource)
      ? { accountId: resource.accountId }
      : null;
  },
  run: async (context, input, scope) => {
    if (scope === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["workspace.create"]);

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
