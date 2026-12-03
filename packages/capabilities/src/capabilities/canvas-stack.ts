import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import {
  applyCanvasVerb,
  canvasVerbOutputSchema,
  shapeIdsSchema,
  STACK_DIRECTIONS,
} from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.stack`: lay a set out in a row or a column. */
export const canvasStack = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    ids: string[];
    direction: (typeof STACK_DIRECTIONS)[number];
    gap: number;
  },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.stack",
  description:
    "Lay two or more shapes out in a row or a column, starting at the box around them, with a gap between neighbouring boxes.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema.min(2),
    direction: z.enum(STACK_DIRECTIONS),
    gap: z.number().finite().min(0).max(10_000),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: {
        kind: "stack",
        ids: input.ids,
        direction: input.direction,
        gap: input.gap,
      },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
