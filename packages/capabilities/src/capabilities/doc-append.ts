import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";
import { authorizedWorkspace } from "../workspace-access";

import {
  blockIdFor,
  blockWriteSchema,
  docBlockOf,
  idempotencyKeySchema,
  writeDoc,
} from "./doc-write";

export const docAppend = defineDocCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    block: z.infer<typeof blockWriteSchema>;
  },
  { revision: string; applied: number; blockId: string },
  WorkspaceRecord
>({
  name: "doc_append",
  description: "Append one block; a heading level defaults to 1.",
  ownerRecordsChange: true,
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    block: blockWriteSchema,
  }),
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "doc_write"),
  run: (context, input, workspace) => {
    const block = docBlockOf(blockIdFor(input.idempotencyKey), input.block);

    return writeDoc(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      blockId: block.id,
      block,
      op: { kind: "append-block", payload: { block } },
    });
  },
});
