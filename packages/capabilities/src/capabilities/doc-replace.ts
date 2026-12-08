import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";

import {
  blockIdSchema,
  blockWriteSchema,
  docBlockOf,
  idempotencyKeySchema,
  writeDoc,
} from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

export const docReplace = defineCapability<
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
  description:
    "Replace one block in a workspace document by its identity, exactly once per key. A paragraph has no level; a heading's level defaults to 1.",
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    blockId: blockIdSchema,
    block: blockWriteSchema,
  }),
  output: z.object({ revision: z.string(), applied: z.number().int(), blockId: z.string() }),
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
