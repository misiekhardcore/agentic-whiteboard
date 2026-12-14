import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { auditSubjectOf } from "../audit";
import { can } from "../can";
import type { NewWorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { WORKSPACE_DESCRIPTION_MAX, WORKSPACE_NAME_MAX } from "./workspace-fields";
import { limitReachedRefusal, workspaceLimitFor } from "./workspace-limit";

export const DEFAULT_WORKSPACE_NAME = "Untitled workspace";

export const createWorkspace = defineCapability<
  { name?: string; description?: string },
  { workspace: Pick<NewWorkspaceRecord, "id" | "name" | "status"> },
  { accountId: string }
>({
  name: "workspace.create",
  ports: ["workspaces", "billing"],
  description:
    "Create a blank workspace in the account, named or default. The account's plan limits how many it holds.",
  ownerRecordsChange: true,
  input: z.object({
    name: z.string().trim().max(WORKSPACE_NAME_MAX).optional(),
    description: z.string().trim().max(WORKSPACE_DESCRIPTION_MAX).optional(),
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
    const description =
      input.description === undefined || input.description === "" ? null : input.description;
    const createdBy =
      context.actor.type === "user" ? context.actor.userId : context.actor.requestedByUserId;

    const limit = await workspaceLimitFor(context, {
      accountId: scope.accountId,
      userId: createdBy,
    });

    const outcome = await context.workspaces.createWithinLimit({
      accountId: scope.accountId,
      name,
      description,
      createdBy,
      limit: limit.limit,
      audit: auditSubjectOf(context, input),
    });

    if (outcome.state === "limit-reached") return limitReachedRefusal(limit, outcome.count);

    return success({ workspace: outcome.workspace });
  },
  changes: () => [{ key: CHANGE_KEYS.workspaces, scope: "account" }],
});
