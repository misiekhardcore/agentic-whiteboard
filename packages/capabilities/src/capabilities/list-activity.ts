import { AUDIT_OUTCOMES, AUDIT_SURFACES } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { ActivityEntryRecord, ActivityReaderPort } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const DEFAULT_ACTIVITY_PAGE = 20;

export const MAX_ACTIVITY_PAGE = 50;

const surfaceEnum = z.enum(AUDIT_SURFACES);
const outcomeEnum = z.enum(AUDIT_OUTCOMES);

export const listActivity = defineCapability<
  {
    surface?: string | string[];
    surfaces?: string[];
    actor?: string;
    actorUserId?: string | null;
    requestedBy?: string;
    agentOnly?: boolean;
    outcome?: string;
    limit?: number;
    cursor?: string;
  },
  {
    entries: ActivityEntryRecord[];
    rows: ActivityEntryRecord[];
    activity: ActivityEntryRecord[];
    nextCursor: string | null;
    total: number;
  },
  { organizationId: string }
>({
  name: "activity_list",
  description: "List account activity rows across surfaces, newest first, paged and filterable.",
  input: z.object({
    surface: z.union([surfaceEnum, z.array(surfaceEnum)]).optional(),
    surfaces: z.array(surfaceEnum).optional(),
    actor: z.string().optional(),
    actorUserId: z.string().nullable().optional(),
    requestedBy: z.string().optional(),
    agentOnly: z.boolean().optional(),
    outcome: outcomeEnum.optional(),
    limit: z.number().int().min(1).max(MAX_ACTIVITY_PAGE).optional(),
    cursor: z.string().min(1).optional(),
  }),
  authorize: async (context) => {
    const organizationId = context.actor.organizationId;

    if (context.organizations !== undefined) {
      const membership = await context.organizations.membership?.({
        organizationId,
        userId: context.actor.userId,
      });
      if (context.organizations.membership !== undefined && membership === null) return null;
    }

    const resource = { organizationId, archived: false };
    return can(context.actor, "workspace_read", resource) ? { organizationId } : null;
  },
  run: async (context, input, scope) => {
    const reader: ActivityReaderPort | undefined =
      context.activity ?? context.activities ?? context.activityReader ?? context.activitiesReader;

    if (reader === undefined) {
      return refusal("not-found", "Activity is not available.");
    }

    let surfaces: string[] | undefined;
    if (input.surface !== undefined) {
      if (Array.isArray(input.surface)) {
        surfaces = input.surface;
      } else {
        surfaces = [input.surface];
      }
    }
    if (input.surfaces !== undefined) {
      surfaces = input.surfaces;
    }

    const result = await reader.list({
      organizationId: scope.organizationId,
      surface: surfaces === undefined ? undefined : surfaces[0],
      surfaces,
      actor: input.actor,
      actorUserId: input.actorUserId === null ? undefined : input.actorUserId,
      requestedBy: input.requestedBy,
      agentOnly: input.agentOnly,
      outcome: input.outcome,
      limit: input.limit ?? DEFAULT_ACTIVITY_PAGE,
      cursor: input.cursor,
    });

    const entries = result.entries ?? result.rows ?? result.activity;

    return success({
      entries,
      rows: entries,
      activity: entries,
      nextCursor: result.nextCursor,
      total: result.total,
    });
  },
});

export const activityList = listActivity;
export const listAccountActivity = listActivity;
export const accountActivity = listActivity;
export const listActivityEntries = listActivity;
