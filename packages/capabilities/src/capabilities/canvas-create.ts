import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, focusedShapeSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * `canvas.create`: focused shapes in, full tldraw records out. An arrow names
 * the shapes its ends attach to, so the binding travels with the arrow instead
 * of needing a verb of its own.
 */
export const canvasCreate = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    shapes: z.infer<typeof focusedShapeSchema>[];
  },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.create",
  description:
    "Create shapes on the workspace canvas. Each shape is one focused intent: a geo with optional text, a text, a note, an arrow, a line or a draw. Give an id to name it later; an arrow's fromId and toId attach its two ends to shapes. Do not create a shape whose id is already on the board.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    shapes: z.array(focusedShapeSchema).min(1).max(50),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "create", shapes: input.shapes },
    });

    if (!result.ok) return result;

    return success({
      ...result,
      shapeIds:
        result.records?.shapes.map((shape) => shape.id) ??
        input.shapes.flatMap((shape) => (shape.id === undefined ? [] : [shape.id])),
    });
  },
});
