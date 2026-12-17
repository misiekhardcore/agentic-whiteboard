import type { Actor, AuditChange, AuditOutcome } from "@v2/contracts";

import type { AuditSubject, CapabilityContext } from "./context";

export function auditSubjectOf(context: CapabilityContext, input: unknown): AuditSubject {
  return {
    actorType: context.actor.type === "agent" ? "AGENT" : "PERSON",
    actorUserId: context.actor.type === "user" ? context.actor.userId : null,
    requestedByUserId: context.actor.type === "agent" ? context.actor.requestedByUserId : null,
    approvedByUserId: context.actor.type === "agent" ? (context.approvedByUserId ?? null) : null,
    runId: context.actor.type === "agent" ? context.actor.runId : null,
    proposalId: context.proposalId ?? null,
    startedAt: Date.now(),
    input,
  };
}

export function personOf(actor: Actor): string | null {
  return actor.type === "user" ? actor.userId : null;
}

export function requestedByOf(actor: Actor): string | null {
  return actor.type === "agent" ? actor.requestedByUserId : null;
}

export function runOf(actor: Actor): string | null {
  return actor.type === "agent" ? actor.runId : null;
}

export function auditChangeOf(input: {
  name: string;
  surface: AuditChange["surface"];
  actor: Actor;
  organizationId: string;
  workspaceId: string | null;
  targetSurfaceId: string | null;
  outcome: AuditOutcome;
  durationMs: number;
  approvedByUserId: string | null;
  proposalId: string | null;
  raw: unknown;
}): AuditChange {
  return {
    surface: input.surface,
    kind: input.name,
    organizationId: input.organizationId,
    workspaceId: input.workspaceId,
    targetSurfaceId: input.targetSurfaceId,
    actorType: input.actor.type === "user" ? "PERSON" : "AGENT",
    actorUserId: personOf(input.actor),
    requestedByUserId: requestedByOf(input.actor),
    approvedByUserId: input.actor.type === "agent" ? input.approvedByUserId : null,
    outcome: input.outcome,
    durationMs: input.durationMs,
    runId: runOf(input.actor),
    proposalId: input.proposalId,
    input: input.raw,
    summary: null,
    details: null,
    reverts: null,
    transactionId: null,
  };
}

export function workspaceIdOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;

  const field = (value as Record<string, unknown>).workspaceId;
  return typeof field === "string" && field.length > 0 ? field : null;
}

export function createdWorkspaceIdOf(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;

  const workspace = (value as Record<string, unknown>).workspace;
  if (typeof workspace !== "object" || workspace === null) return null;

  const id = (workspace as Record<string, unknown>).id;
  return typeof id === "string" && id.length > 0 ? id : null;
}

export function surfaceTargetOf(
  surface: AuditChange["surface"],
  workspaceId: string | null,
  authorized: unknown,
): string | null {
  if (surface === "CANVAS") return workspaceId;
  if (surface !== "DOC") return null;

  if (typeof authorized === "object" && authorized !== null) {
    const docRoomId = (authorized as Record<string, unknown>).docRoomId;
    if (typeof docRoomId === "string" && docRoomId.length > 0) return docRoomId;
  }

  return null;
}
