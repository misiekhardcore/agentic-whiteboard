import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, shapeUpdateSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.update`: the fields an existing shape changes, one write. */
export const canvasUpdate = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    shapes: z.infer<typeof shapeUpdateSchema>[];
  },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.update",
  description:
    "Change existing shapes on the workspace canvas: position, rotation, lock, opacity or tldraw props. Each shape is named by id and written at most once per call.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    shapes: z.array(shapeUpdateSchema).min(1).max(50),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "update", shapes: input.shapes },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.shapes.map((shape) => shape.id) });
  },
});
