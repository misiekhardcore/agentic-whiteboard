import type { Actor } from "./actor";
import { isActor } from "./actor";
import { IDEMPOTENCY_KEY_PATTERN } from "./doc-content";
import { isJsonValue } from "./json";
import type { ApplyMode, ContentOp } from "./room-owner";

export type ApplyRequest = {
  actor: Actor;
  idempotencyKey: string;
  ops: ContentOp[];
  mode: ApplyMode;
  proposalId: string | null;
  approvedByUserId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isApplyMode(value: unknown): value is ApplyMode {
  return value === "auto" || value === "server" || value === "client";
}

function attributionOf(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

export function readApplyRequest(value: unknown): ApplyRequest | null {
  if (!isRecord(value)) return null;
  if (!isActor(value.actor)) return null;
  if (
    typeof value.idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(value.idempotencyKey)
  ) {
    return null;
  }

  const mode = value.mode === undefined ? "auto" : value.mode;
  if (!isApplyMode(mode)) return null;

  const proposalId = attributionOf(value.proposalId);
  const approvedByUserId = attributionOf(value.approvedByUserId);
  if (proposalId === undefined || approvedByUserId === undefined) return null;

  if (!Array.isArray(value.ops)) return null;

  const ops: ContentOp[] = [];
  for (const op of value.ops) {
    if (!isRecord(op) || typeof op.kind !== "string" || op.kind.length === 0) return null;
    if (!isJsonValue(op.payload)) return null;
    ops.push({ kind: op.kind, payload: op.payload });
  }

  return {
    actor: value.actor,
    idempotencyKey: value.idempotencyKey,
    ops,
    mode,
    proposalId,
    approvedByUserId,
  };
}
