import { AUDIT_OUTCOMES, AUDIT_SURFACES } from "@v2/contracts";
import type { ActivityEntryRecord } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import { defineCapability } from "../define";
import { refusal, success } from "../result";
import { organizationWorkspaceResource } from "../workspace-access";

export const DEFAULT_ACTIVITY_PAGE = 20;

export const MAX_ACTIVITY_PAGE = 50;

const surfaceEnum = z.enum(AUDIT_SURFACES);
const outcomeEnum = z.enum(AUDIT_OUTCOMES);

export const listActivity = defineCapability<
  {
    surface?: string | string[];
    actor?: string;
    agentOnly?: boolean;
    outcome?: string;
    limit?: number;
    cursor?: string;
  },
  {
    entries: ActivityEntryRecord[];
    nextCursor: string | null;
    total: number;
  },
  { organizationId: string }
>({
  name: "activity_list",
  description: "List account activity rows across surfaces, newest first, paged and filterable.",
  input: z.object({
    surface: z.union([surfaceEnum, z.array(surfaceEnum)]).optional(),
    actor: z.string().optional(),
    agentOnly: z.boolean().optional(),
    outcome: outcomeEnum.optional(),
    limit: z.number().int().min(1).max(MAX_ACTIVITY_PAGE).optional(),
    cursor: z.string().min(1).optional(),
  }),
  authorize: (context) => {
    const resource = organizationWorkspaceResource(context.actor);
    return can(context.actor, "workspace_read", resource)
      ? { organizationId: resource.organizationId }
      : null;
  },
  run: async (context, input, scope) => {
    const reader = context.activity;

    if (reader === undefined) {
      return refusal("not-found", "Activity is not available.");
    }

    const result = await reader.list({
      organizationId: scope.organizationId,
      surface: input.surface,
      actor: input.actor,
      agentOnly: input.agentOnly,
      outcome: input.outcome,
      limit: input.limit ?? DEFAULT_ACTIVITY_PAGE,
      cursor: input.cursor,
    });

    return success({
      entries: result.entries,
      nextCursor: result.nextCursor,
      total: result.total,
    });
  },
});
