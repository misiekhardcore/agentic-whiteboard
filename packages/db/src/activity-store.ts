import type { ActivityEntryRecord } from "@v2/contracts";
import { isAuditActorType, isAuditOutcome, isAuditSurface } from "@v2/contracts";
import { and, count, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { alias } from "drizzle-orm/pg-core";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { user, workspace, workspaceActivity } from "./schema";

export type ActivityDatabase = NodePgDatabase<Record<string, unknown>>;

export type ActivityListInput = {
  organizationId: string;
  surface?: string | string[];
  actor?: string;
  agentOnly?: boolean;
  outcome?: string;
  limit?: number;
  cursor?: string;
};

export type ActivityListResult = {
  entries: ActivityEntryRecord[];
  nextCursor: string | null;
  total: number;
};

export type ActivityStores = {
  list(input: ActivityListInput): Promise<ActivityListResult>;
};

export type ActivityStore = ActivityStores & {
  close(): Promise<void>;
};

type CursorPosition = {
  createdAt: Date;
  sequence: number;
};

const approver = alias(user, "approver");

function parseCursor(cursor: string): CursorPosition | null {
  const separator = cursor.lastIndexOf("|");
  if (separator <= 0 || separator === cursor.length - 1) return null;

  const timestamp = Date.parse(cursor.slice(0, separator));
  const sequence = Number(cursor.slice(separator + 1));
  if (Number.isNaN(timestamp) || !Number.isInteger(sequence) || sequence < 1) return null;

  return { createdAt: new Date(timestamp), sequence };
}

function cursorOf(row: CursorPosition): string {
  return `${row.createdAt.toISOString()}|${row.sequence}`;
}

export function activityStores(database: ActivityDatabase): ActivityStores {
  return {
    async list(input) {
      const limit = Math.max(1, Math.min(100, input.limit ?? 20));
      const filters = [eq(workspaceActivity.organizationId, input.organizationId)];

      if (input.surface !== undefined) {
        const requested = Array.isArray(input.surface) ? input.surface : [input.surface];
        const surfaces = requested.filter(isAuditSurface);
        if (surfaces.length === 0) return { entries: [], nextCursor: null, total: 0 };
        filters.push(inArray(workspaceActivity.surface, surfaces));
      }

      if (input.actor !== undefined) {
        filters.push(eq(workspaceActivity.actorUserId, input.actor));
      }

      if (input.agentOnly === true) {
        filters.push(eq(workspaceActivity.actorType, "AGENT"));
      }

      if (input.outcome !== undefined) {
        if (!isAuditOutcome(input.outcome)) return { entries: [], nextCursor: null, total: 0 };
        filters.push(eq(workspaceActivity.outcome, input.outcome));
      }

      const [totalRow] = await database
        .select({ value: count() })
        .from(workspaceActivity)
        .where(and(...filters));
      const total = Number(totalRow?.value ?? 0);
      if (total === 0) return { entries: [], nextCursor: null, total };

      const position = input.cursor === undefined ? null : parseCursor(input.cursor);
      if (input.cursor !== undefined && position === null) {
        return { entries: [], nextCursor: null, total };
      }

      const after =
        position === null
          ? undefined
          : or(
              lt(workspaceActivity.createdAt, position.createdAt),
              and(
                eq(workspaceActivity.createdAt, position.createdAt),
                lt(workspaceActivity.sequence, position.sequence),
              ),
            );

      const rows = await database
        .select({
          id: workspaceActivity.id,
          sequence: workspaceActivity.sequence,
          surface: workspaceActivity.surface,
          kind: workspaceActivity.kind,
          organizationId: workspaceActivity.organizationId,
          workspaceId: workspaceActivity.workspaceId,
          workspaceName: workspace.name,
          targetSurfaceId: workspaceActivity.targetSurfaceId,
          actorType: workspaceActivity.actorType,
          actorUserId: workspaceActivity.actorUserId,
          actorName: user.name,
          approvedByUserId: workspaceActivity.approvedByUserId,
          approverName: approver.name,
          outcome: workspaceActivity.outcome,
          durationMs: workspaceActivity.durationMs,
          runId: workspaceActivity.runId,
          proposalId: workspaceActivity.proposalId,
          summary: workspaceActivity.summary,
          details: workspaceActivity.details,
          reverts: workspaceActivity.reverts,
          createdAt: workspaceActivity.createdAt,
        })
        .from(workspaceActivity)
        .leftJoin(user, eq(user.id, workspaceActivity.actorUserId))
        .leftJoin(workspace, eq(workspace.id, workspaceActivity.workspaceId))
        .leftJoin(approver, eq(approver.id, workspaceActivity.approvedByUserId))
        .where(and(...filters, after))
        .orderBy(desc(workspaceActivity.createdAt), desc(workspaceActivity.sequence))
        .limit(limit + 1);

      const page = rows.slice(0, limit);
      const last = page.at(-1);

      return {
        entries: page.map((row) => ({
          id: row.id,
          surface: isAuditSurface(row.surface) ? row.surface : "WORKSPACE",
          kind: row.kind,
          organizationId: row.organizationId,
          workspaceId: row.workspaceId,
          workspaceName: row.workspaceName,
          targetSurfaceId: row.targetSurfaceId,
          actorType: isAuditActorType(row.actorType) ? row.actorType : "PERSON",
          actorUserId: row.actorUserId,
          actorName: row.actorName,
          approvedByUserId: row.approvedByUserId,
          approverName: row.approverName,
          outcome: isAuditOutcome(row.outcome) ? row.outcome : "SUCCEEDED",
          durationMs: row.durationMs,
          runId: row.runId,
          proposalId: row.proposalId,
          summary: row.summary,
          details: row.details,
          reverts: row.reverts,
          createdAt: row.createdAt.toISOString(),
        })),
        nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null,
        total,
      };
    },
  };
}

export function createActivityStore(source: DatabaseSource): ActivityStore {
  const { database, pool } = resolveDatabase(source);

  return { ...activityStores(database), close: () => pool.end() };
}
