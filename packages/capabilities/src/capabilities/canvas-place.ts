import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, shapeIdsSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.place`: move a set so its bounding box sits at a point. */
export const canvasPlace = defineCapability<
  { workspaceId: string; idempotencyKey: string; ids: string[]; x: number; y: number },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.place",
  description:
    "Move a set of shapes so the box around them starts at x and y, keeping their relative layout.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema,
    x: z.number().finite().min(-100_000).max(100_000),
    y: z.number().finite().min(-100_000).max(100_000),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "place", ids: input.ids, x: input.x, y: input.y },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
