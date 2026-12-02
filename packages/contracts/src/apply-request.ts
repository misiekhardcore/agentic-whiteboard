import type { Actor } from "./actor";
import { isActor } from "./actor";
import { IDEMPOTENCY_KEY_PATTERN } from "./doc-content";
import type { JsonValue } from "./json";
import type { ContentOp } from "./room-owner";

/** The body a service door forwards to a room owner's `apply`. */
export type ApplyRequest = {
  actor: Actor;
  idempotencyKey: string;
  ops: ContentOp[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads the apply body both room owners accept. The document and canvas doors
 * parse the same request, so the shape, the actor and the request key are
 * checked here once; a malformed body is `null`, never a half-built batch.
 */
export function readApplyRequest(value: unknown): ApplyRequest | null {
  if (!isRecord(value)) return null;
  if (!isActor(value.actor)) return null;
  if (
    typeof value.idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(value.idempotencyKey)
  ) {
    return null;
  }
  if (!Array.isArray(value.ops)) return null;

  const ops: ContentOp[] = [];
  for (const op of value.ops) {
    if (!isRecord(op) || typeof op.kind !== "string" || op.kind.length === 0) return null;
    ops.push({ kind: op.kind, payload: op.payload as JsonValue });
  }

  return { actor: value.actor, idempotencyKey: value.idempotencyKey, ops };
}
