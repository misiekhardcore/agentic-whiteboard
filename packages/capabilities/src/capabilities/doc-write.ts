import { BLOCK_ID_PATTERN, IDEMPOTENCY_KEY_PATTERN } from "@v2/contracts";
import type { ContentOp, DocBlockWrite, Result } from "@v2/contracts";
import { z } from "zod";

import { workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import type { PortContext } from "../ports";
import { refusal, roomRefusal, success } from "../result";

export const BLOCK_KINDS = ["paragraph", "heading"] as const;

export const blockWriteSchema = z.object({
  kind: z.enum(BLOCK_KINDS),
  level: z.number().int().min(1).max(6).nullable().optional(),
  text: z.string().min(1).max(10_000),
});

export type BlockWrite = z.infer<typeof blockWriteSchema>;

export function docBlockOf(id: string, block: BlockWrite): DocBlockWrite {
  return {
    id,
    kind: block.kind,
    level: block.kind === "paragraph" ? null : (block.level ?? 1),
    text: block.text,
  };
}

export const idempotencyKeySchema = z.string().regex(IDEMPOTENCY_KEY_PATTERN);
export const blockIdSchema = z.string().regex(BLOCK_ID_PATTERN);

export type DocWriteOutcome = { revision: string; applied: number; blockId: string };

export function blockIdFor(idempotencyKey: string): string {
  return `block_${idempotencyKey}`;
}

export async function writeDoc(
  context: PortContext<readonly ["rooms"]>,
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
      proposalId: context.proposalId ?? null,
      approvedByUserId: context.approvedByUserId ?? null,
    });

    return success({
      revision: result.revision,
      applied: result.applied,
      blockId: input.blockId,
    });
  } catch (error) {
    return roomRefusal(error, "document");
  }
}
