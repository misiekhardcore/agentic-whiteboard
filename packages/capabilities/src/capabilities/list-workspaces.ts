import { WORKSPACE_STATUSES, WORKSPACE_SURFACES } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { WorkspaceSummaryRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

const summarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(WORKSPACE_STATUSES),
  surfaces: z.array(z.enum(WORKSPACE_SURFACES)),
  lastActivityAt: z.string(),
  touchedBy: z.string().nullable(),
});

export const DEFAULT_LIST_PAGE = 20;

export const MAX_LIST_PAGE = 50;

const DESCRIPTION_CHARS = 280;

export const listWorkspaces = defineCapability<
  { includeArchived?: boolean; limit?: number; cursor?: string },
  { workspaces: WorkspaceSummaryRecord[]; nextCursor: string | null; total: number },
  { accountId: string }
>({
  name: "workspace.list",
  description:
    "List the active account's workspaces, newest activity first: the board's cards. One call returns one page (20 rows unless `limit` names fewer or more, 50 at most), `nextCursor` for the rest and `total`. Pass `includeArchived` to see archived ones. Answer board questions from these rows; never name a workspace they do not contain.",
  input: z.object({
    includeArchived: z.boolean().optional(),
    limit: z.number().int().min(1).max(MAX_LIST_PAGE).optional(),
    cursor: z.string().min(1).optional(),
  }),
  output: z.object({
    workspaces: z.array(summarySchema),
    nextCursor: z.string().nullable(),
    total: z.number().int().nonnegative(),
  }),
  authorize: (context) => {
    const resource = { accountId: context.actor.accountId, archived: false };
    return can(context.actor, "workspace.read", resource)
      ? { accountId: resource.accountId }
      : null;
  },
  run: async (context, input, scope) => {
    const workspaces = newestActivityFirst(
      await context.workspaces.listForAccount(scope.accountId, {
        includeArchived: input.includeArchived === true,
      }),
    );

    const start = input.cursor === undefined ? 0 : startAfter(workspaces, input.cursor);
    if (start === null) return refusal("not-found", "That page is no longer in the index.");

    const limit = input.limit ?? DEFAULT_LIST_PAGE;
    const page = workspaces.slice(start, start + limit);
    const last = page.at(-1);

    return success({
      workspaces: page.map(abbreviated),
      nextCursor: last === undefined || start + limit >= workspaces.length ? null : cursorOf(last),
      total: workspaces.length,
    });
  },
});

function cursorOf(workspace: WorkspaceSummaryRecord): string {
  return `${workspace.lastActivityAt}|${workspace.id}`;
}

function startAfter(workspaces: readonly WorkspaceSummaryRecord[], cursor: string): number | null {
  const separator = cursor.indexOf("|");
  if (separator <= 0 || separator === cursor.length - 1) return null;

  const at = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(Date.parse(at))) return null;

  const exact = workspaces.findIndex((one) => one.id === id && one.lastActivityAt === at);
  if (exact !== -1) return exact + 1;

  const next = workspaces.findIndex((one) => Date.parse(one.lastActivityAt) < Date.parse(at));
  return next === -1 ? null : next;
}

function abbreviated(workspace: WorkspaceSummaryRecord): WorkspaceSummaryRecord {
  const description = workspace.description;
  if (description === null || description.length <= DESCRIPTION_CHARS) return workspace;

  return { ...workspace, description: `${description.slice(0, DESCRIPTION_CHARS - 1)}…` };
}

function newestActivityFirst(workspaces: WorkspaceSummaryRecord[]): WorkspaceSummaryRecord[] {
  return [...workspaces].sort(
    (left, right) => Date.parse(right.lastActivityAt) - Date.parse(left.lastActivityAt),
  );
}
