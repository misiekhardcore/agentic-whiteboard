import type { Actor } from "./actor";
import { isActor } from "./actor";
import { IDEMPOTENCY_KEY_PATTERN } from "./doc-content";
import type { JsonValue } from "./json";
import type { ApplyMode, ContentOp } from "./room-owner";

/** The body a service door forwards to a room owner's `apply`. */
export type ApplyRequest = {
  actor: Actor;
  idempotencyKey: string;
  ops: ContentOp[];
  mode: ApplyMode;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isApplyMode(value: unknown): value is ApplyMode {
  return value === "auto" || value === "server" || value === "client";
}

/**
 * Reads the apply body both room owners accept. The mode is optional and
 * defaults to `auto`; an unknown mode is refused rather than coerced.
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

  const mode = value.mode === undefined ? "auto" : value.mode;
  if (!isApplyMode(mode)) return null;

  if (!Array.isArray(value.ops)) return null;

  const ops: ContentOp[] = [];
  for (const op of value.ops) {
    if (!isRecord(op) || typeof op.kind !== "string" || op.kind.length === 0) return null;
    ops.push({ kind: op.kind, payload: op.payload as JsonValue });
  }

  return { actor: value.actor, idempotencyKey: value.idempotencyKey, ops, mode };
}
