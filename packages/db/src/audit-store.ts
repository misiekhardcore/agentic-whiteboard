import { createHash, randomUUID } from "node:crypto";

import { auditSummary, isAuditActorType, isAuditOutcome, isAuditSurface } from "@v2/contracts";
import type { AuditChange, AuditRecorder } from "@v2/contracts";

import { workspaceActivity } from "./schema";
import type { WorkspaceDatabase } from "./workspace-store";

export type AuditExecutor = {
  insert(table: typeof workspaceActivity): {
    values(values: typeof workspaceActivity.$inferInsert): PromiseLike<unknown>;
  };
};

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));

  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
}

export function hashAuditInput(input: unknown): string | null {
  if (input === undefined) return null;

  return createHash("sha256").update(stableJson(input)).digest("hex");
}

function assertAuditable(change: AuditChange): void {
  if (!isAuditSurface(change.surface)) {
    throw new Error(`The audit log has no surface ${String(change.surface)}.`);
  }
  if (!isAuditActorType(change.actorType)) {
    throw new Error(`The audit log has no actor type ${String(change.actorType)}.`);
  }
  if (!isAuditOutcome(change.outcome)) {
    throw new Error(`The audit log has no outcome ${String(change.outcome)}.`);
  }
  if (change.kind.trim().length === 0 || change.kind.length > 120) {
    throw new Error("An audit row needs a kind of at most 120 characters.");
  }
}

export async function recordChange(executor: AuditExecutor, change: AuditChange): Promise<void> {
  assertAuditable(change);

  await executor.insert(workspaceActivity).values({
    id: randomUUID(),
    workspaceId: change.workspaceId,
    organizationId: change.organizationId,
    surface: change.surface,
    kind: change.kind,
    actorType: change.actorType,
    actorUserId: change.actorUserId,
    requestedByUserId: change.requestedByUserId,
    approvedByUserId: change.approvedByUserId,
    outcome: change.outcome,
    durationMs: change.durationMs,
    runId: change.runId,
    proposalId: change.proposalId,
    inputHash: hashAuditInput(change.input),
    targetSurfaceId: change.targetSurfaceId,
    summary:
      change.summary === null
        ? null
        : auditSummary({
            added: change.summary.added,
            modified: change.summary.modified,
            removed: change.summary.removed,
            ids: change.summary.ids,
          }),
    details: change.details,
    reverts: change.reverts,
    transactionId: change.transactionId,
  });
}

export function createAuditStore(database: WorkspaceDatabase): AuditRecorder {
  return {
    record: (change) => recordChange(database, change),
  };
}
