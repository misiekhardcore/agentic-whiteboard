import { isOneOf } from "./guards";
import type { JsonValue } from "./json";

export const AUDIT_SURFACES = ["WORKSPACE", "DOC", "CANVAS"] as const;

export type AuditSurface = (typeof AUDIT_SURFACES)[number];

export const AUDIT_OUTCOMES = [
  "SUCCEEDED",
  "REFUSED",
  "INVALID_INPUT",
  "NOT_FOUND",
  "FAILED",
] as const;

export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const AUDIT_ACTOR_TYPES = ["PERSON", "AGENT"] as const;

export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

export const WORKSPACE_CHANGE_KINDS = [
  "CREATED",
  "RENAMED",
  "DESCRIBED",
  "STAGE_MOVED",
  "ARCHIVED",
  "RESTORED",
  "DELETED",
] as const;

export type WorkspaceChangeKind = (typeof WORKSPACE_CHANGE_KINDS)[number];

export const CONTENT_CHANGE_KINDS = [
  "DOC_EDITED",
  "DOC_SAVED",
  "CANVAS_EDITED",
  "CANVAS_SAVED",
] as const;

export type ContentChangeKind = (typeof CONTENT_CHANGE_KINDS)[number];

export const MAX_AUDIT_IDS = 50;

export type AuditSummary = {
  added: number;
  modified: number;
  removed: number;
  ids: string[];
  totalIds: number;
};

export type ActivityEntryRecord = {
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

export type AuditChange = {
  surface: AuditSurface;
  kind: string;
  organizationId: string;
  workspaceId: string | null;
  targetSurfaceId: string | null;
  actorType: AuditActorType;
  actorUserId: string | null;
  approvedByUserId: string | null;
  outcome: AuditOutcome;
  durationMs: number | null;
  runId: string | null;
  proposalId: string | null;
  input?: unknown;
  summary: AuditSummary | null;
  details: Record<string, JsonValue> | null;
  reverts: string | null;
  transactionId: string | null;
};

export type AuditRecorder = {
  record(change: AuditChange): Promise<void>;
};

function countOf(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

export function auditSummary(input: {
  added?: number;
  modified?: number;
  removed?: number;
  ids?: readonly string[];
}): AuditSummary | null {
  const added = countOf(input.added);
  const modified = countOf(input.modified);
  const removed = countOf(input.removed);
  const unique = [...new Set(input.ids ?? [])].filter((id) => id.length > 0);

  if (added === 0 && modified === 0 && removed === 0 && unique.length === 0) return null;

  return {
    added,
    modified,
    removed,
    ids: unique.slice(0, MAX_AUDIT_IDS),
    totalIds: unique.length,
  };
}

export function isAuditSurface(value: unknown): value is AuditSurface {
  return isOneOf(value, AUDIT_SURFACES);
}

export function isAuditOutcome(value: unknown): value is AuditOutcome {
  return isOneOf(value, AUDIT_OUTCOMES);
}

export function isAuditActorType(value: unknown): value is AuditActorType {
  return isOneOf(value, AUDIT_ACTOR_TYPES);
}

export function isWorkspaceChangeKind(value: unknown): value is WorkspaceChangeKind {
  return isOneOf(value, WORKSPACE_CHANGE_KINDS);
}

export function isContentChangeKind(value: unknown): value is ContentChangeKind {
  return isOneOf(value, CONTENT_CHANGE_KINDS);
}
