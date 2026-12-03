import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, shapeIdsSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.delete`: remove shapes by id; the bindings that name them go first. */
export const canvasDelete = defineCapability<
  { workspaceId: string; idempotencyKey: string; ids: string[] },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.delete",
  description:
    "Delete shapes from the workspace canvas by id. A binding that attaches an arrow to a deleted shape is removed with it. Naming a shape that is not on the board refuses the call.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema,
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "delete", ids: input.ids },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
