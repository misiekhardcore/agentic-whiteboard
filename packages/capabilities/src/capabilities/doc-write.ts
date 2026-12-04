import {
  BLOCK_ID_PATTERN,
  IDEMPOTENCY_KEY_PATTERN,
  RoomOwnerError,
  isDocProjection,
} from "@v2/contracts";
import type { ContentOp, DocBlockWrite, Refusal, Result, Verification } from "@v2/contracts";
import { z } from "zod";

import { can, workspaceReadOnly } from "../can";
import type { CapabilityContext, WorkspaceRecord } from "../context";
import { refusal, success } from "../result";

/** The block a caller wants written; the owner adds who wrote it. */
export const blockWriteSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("paragraph"),
    level: z.null().default(null),
    text: z.string().min(1).max(10_000),
  }),
  z.object({
    kind: z.literal("heading"),
    level: z.number().int().min(1).max(6),
    text: z.string().min(1).max(10_000),
  }),
]);

export const idempotencyKeySchema = z.string().regex(IDEMPOTENCY_KEY_PATTERN);
export const blockIdSchema = z.string().regex(BLOCK_ID_PATTERN);

export type DocWriteOutcome = { revision: string; applied: number; blockId: string };

/**
 * A block id is derived from the request key, so a retry addresses the same
 * block even if the first response was lost. The owner records the key too,
 * which is what makes the retry apply nothing.
 */
export function blockIdFor(idempotencyKey: string): string {
  return `block_${idempotencyKey}`;
}

/** The one authorization rule every document write uses. */
export async function authorizeDocWrite(
  context: CapabilityContext,
  workspaceId: string,
): Promise<WorkspaceRecord | null> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) return null;
  return can(context.actor, "workspace.write", workspace) ? workspace : null;
}

/**
 * The one write path: the lifecycle refusal, the room reference, the apply
 * call and the refusal mapping live here, so a new write operation cannot
 * forget one of them. The capability keeps only its public schema and the
 * operation it builds.
 */
export async function writeDoc(
  context: CapabilityContext,
  workspace: WorkspaceRecord,
  input: {
    idempotencyKey: string;
    blockId: string;
    block: DocBlockWrite;
    op: ContentOp;
  },
): Promise<Result<DocWriteOutcome>> {
  if (workspaceReadOnly(workspace)) {
    return refusal("read-only", "This workspace is archived and the document refuses writes.");
  }

  try {
    const result = await context.rooms.apply({
      room: { kind: "doc", id: workspace.docRoomId, accountId: workspace.accountId },
      actor: context.actor,
      idempotencyKey: input.idempotencyKey,
      ops: [input.op],
    });

    return success({
      revision: result.revision,
      applied: result.applied,
      blockId: input.blockId,
    });
  } catch (error) {
    return roomRefusal(error);
  }
}

/**
 * Re-reads the document and confirms the block a write reported is there with
 * the text it was given. A commit that reports success without the content is a
 * conflict the caller has to see, not a success to believe.
 */
export async function verifyBlockWritten(
  context: CapabilityContext,
  workspaceId: string,
  blockId: string,
  text: string,
): Promise<Verification> {
  const workspace = await context.workspaces.findById(workspaceId);
  if (workspace === null) {
    return { ok: false, error: "The workspace is no longer there to confirm the change." };
  }

  let snapshot;
  try {
    snapshot = await context.rooms.snapshot({
      kind: "doc",
      id: workspace.docRoomId,
      accountId: workspace.accountId,
    });
  } catch {
    return { ok: false, error: "The document could not be re-read to confirm the change." };
  }

  if (!isDocProjection(snapshot.content)) {
    return { ok: false, error: "The document service returned no readable content." };
  }

  const block = snapshot.content.blocks.find((candidate) => candidate.id === blockId);
  if (block === undefined) {
    return { ok: false, error: `The document does not contain block ${blockId} after the change.` };
  }

  return block.text === text
    ? { ok: true }
    : { ok: false, error: "The block does not hold the text the change wrote." };
}

/** A write the room owner refused is a value the caller can read and retry. */
export function roomRefusal(error: unknown): Refusal {
  if (error instanceof RoomOwnerError) {
    switch (error.code) {
      case "invalid-ops":
        return refusal("invalid-input", error.message);
      case "room-revoked":
        return refusal("read-only", "This workspace is archived and the document refuses writes.");
      case "room-not-found":
        return refusal("unavailable", "The document is unavailable right now.");
      case "apply-refused":
        return refusal("unavailable", "The document service refused the write.");
    }
  }

  return refusal("unavailable", "The document could not be written right now.");
}
