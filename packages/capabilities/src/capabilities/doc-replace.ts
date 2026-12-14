import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";

import {
  blockIdSchema,
  blockWriteSchema,
  docBlockOf,
  idempotencyKeySchema,
  writeDoc,
} from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

export const docReplace = defineDocCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    blockId: string;
    block: z.infer<typeof blockWriteSchema>;
  },
  { revision: string; applied: number; blockId: string },
  WorkspaceRecord
>({
  name: "doc.replace",
  ports: ["workspaces", "rooms"],
  description: "Replace one block by id; a heading level defaults to 1.",
  ownerRecordsChange: true,
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    blockId: blockIdSchema,
    block: blockWriteSchema,
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: (context, input, workspace) => {
    const block = docBlockOf(input.blockId, input.block);

    return writeDoc(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      blockId: block.id,
      block,
      op: { kind: "replace-block", payload: { blockId: input.blockId, block } },
    });
  },
});
