import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";

import {
  blockIdFor,
  blockWriteSchema,
  docBlockOf,
  idempotencyKeySchema,
  writeDoc,
} from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

export const docAppend = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    block: z.infer<typeof blockWriteSchema>;
  },
  { revision: string; applied: number; blockId: string },
  WorkspaceRecord
>({
  name: "doc.append",
  description:
    "Append one block to a workspace document, exactly once per request key. A paragraph has no level; a heading's level defaults to 1.",
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    block: blockWriteSchema,
  }),
  output: z.object({ revision: z.string(), applied: z.number().int(), blockId: z.string() }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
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
