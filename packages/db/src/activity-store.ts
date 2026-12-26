import type {
  AuditActorType,
  AuditOutcome,
  AuditSummary,
  AuditSurface,
  JsonValue,
} from "@v2/contracts";
import { desc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { alias } from "drizzle-orm/pg-core";

import type { DatabaseSource } from "./database";
import { resolveDatabase } from "./database";
import { user, workspace, workspaceActivity } from "./schema";

export type ActivityDatabase = NodePgDatabase<Record<string, unknown>>;

export type ActivityEntry = {
  id: string;
  sequence: number;
  surface: AuditSurface;
  kind: string;
  organizationId: string;
  workspaceId: string | null;
  workspaceName: string | null;
  targetSurfaceId: string | null;
  actorType: AuditActorType;
  actorUserId: string | null;
  actorName: string | null;
  approvedByUserId: string | null;
  approverName: string | null;
  outcome: AuditOutcome;
  durationMs: number | null;
  runId: string | null;
  proposalId: string | null;
  summary: AuditSummary | null;
  details: Record<string, JsonValue> | null;
  reverts: string | null;
  createdAt: string;
};

export type ActivityReaderInput = {
  organizationId: string;
  surface?: unknown;
  surfaces?: readonly unknown[];
  actor?: unknown;
  actorUserId?: unknown;
  requestedBy?: unknown;
  agentOnly?: unknown;
  outcome?: unknown;
  limit?: number;
  cursor?: string;
};

export type ActivityListInput = ActivityReaderInput;

export type ActivityListResult = {
  entries: ActivityEntry[];
  rows: ActivityEntry[];
  activity: ActivityEntry[];
  nextCursor: string | null;
  total: number;
};

export type ActivityStore = {
  list(input: ActivityReaderInput): Promise<ActivityListResult>;
};

export type ActivityStores = ActivityStore & { close(): Promise<void> };

const approver = alias(user, "approver");

function isAuditSurface(value: string): value is AuditSurface {
  return value === "WORKSPACE" || value === "DOC" || value === "CANVAS";
}

function isAuditOutcome(value: string): value is AuditOutcome {
  return (
    value === "SUCCEEDED" ||
    value === "REFUSED" ||
    value === "INVALID_INPUT" ||
    value === "NOT_FOUND" ||
    value === "FAILED"
  );
}

function isAuditActorType(value: string): value is AuditActorType {
  return value === "PERSON" || value === "AGENT";
}

function cursorOf(entry: ActivityEntry): string {
  return `${entry.createdAt}|${entry.id}`;
}

function startAfter(entries: readonly ActivityEntry[], cursor: string): number | null {
  const separator = cursor.indexOf("|");
  if (separator <= 0 || separator === cursor.length - 1) return null;

  const at = cursor.slice(0, separator);
  const id = cursor.slice(separator + 1);
  if (Number.isNaN(Date.parse(at))) return null;

  const exact = entries.findIndex((one) => one.id === id && one.createdAt === at);
  if (exact !== -1) return exact + 1;

  const next = entries.findIndex((one) => Date.parse(one.createdAt) < Date.parse(at));
  return next === -1 ? null : next;
}

export function activityStores(database: ActivityDatabase): ActivityStore {
  return {
    async list(input) {
      const limit = Math.max(1, Math.min(100, input.limit ?? 20));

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
        .where(eq(workspaceActivity.organizationId, input.organizationId))
        .orderBy(desc(workspaceActivity.createdAt), desc(workspaceActivity.sequence));

      const surfaces = new Set<AuditSurface>();
      if (input.surface !== undefined) {
        const list = Array.isArray(input.surface) ? input.surface : [input.surface];
        for (const value of list) {
          if (isAuditSurface(String(value))) surfaces.add(value as AuditSurface);
        }
      }
      if (input.surfaces !== undefined) {
        for (const value of input.surfaces) {
          if (isAuditSurface(String(value))) surfaces.add(value as AuditSurface);
        }
      }

      const actorFilter = (input.actorUserId ?? input.actor ?? input.requestedBy ?? null) as
        string | null;

      const filtered = rows
        .map((row) => ({
          id: row.id,
          sequence: Number(row.sequence ?? 0),
          surface: isAuditSurface(String(row.surface))
            ? (row.surface as AuditSurface)
            : "WORKSPACE",
          kind: String(row.kind),
          organizationId: String(row.organizationId),
          workspaceId: row.workspaceId ?? null,
          workspaceName: row.workspaceName ?? null,
          targetSurfaceId: row.targetSurfaceId ?? null,
          actorType: isAuditActorType(String(row.actorType))
            ? (row.actorType as AuditActorType)
            : "PERSON",
          actorUserId: row.actorUserId ?? null,
          actorName: row.actorName ?? null,
          approvedByUserId: row.approvedByUserId ?? null,
          approverName: row.approverName ?? null,
          outcome: isAuditOutcome(String(row.outcome))
            ? (row.outcome as AuditOutcome)
            : "SUCCEEDED",
          durationMs: row.durationMs ?? null,
          runId: row.runId ?? null,
          proposalId: row.proposalId ?? null,
          summary: row.summary ?? null,
          details: row.details ?? null,
          reverts: row.reverts ?? null,
          createdAt: row.createdAt.toISOString(),
        }))
        .filter((entry) => {
          if (surfaces.size > 0 && !surfaces.has(entry.surface)) return false;
          if (actorFilter !== null && entry.actorUserId !== actorFilter) return false;
          if (input.agentOnly === true && entry.actorType !== "AGENT") return false;
          if (input.outcome !== undefined && entry.outcome !== (input.outcome as AuditOutcome))
            return false;
          return true;
        });

      const start = input.cursor === undefined ? 0 : startAfter(filtered, input.cursor);
      if (start === null) {
        return { entries: [], rows: [], activity: [], nextCursor: null, total: filtered.length };
      }

      const page = filtered.slice(start, start + limit);
      const last = page.at(-1);

      const result = {
        entries: page,
        rows: page,
        activity: page,
        nextCursor: last === undefined || start + limit >= filtered.length ? null : cursorOf(last),
        total: filtered.length,
      };
      return result;
    },
  };
}

export function createActivityStore(source: DatabaseSource): ActivityStores {
  const { database, pool } = resolveDatabase(source);
  const owned = typeof source === "string";
  const store = activityStores(database);
  return {
    ...store,
    close: async () => {
      if (owned) await pool.end();
    },
  };
}
