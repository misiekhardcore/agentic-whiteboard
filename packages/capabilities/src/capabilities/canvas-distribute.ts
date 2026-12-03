import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import {
  applyCanvasVerb,
  canvasVerbOutputSchema,
  DISTRIBUTE_AXES,
  shapeIdsSchema,
} from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.distribute`: equal gaps between a set's shapes. */
export const canvasDistribute = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    ids: string[];
    axis: (typeof DISTRIBUTE_AXES)[number];
  },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.distribute",
  description:
    "Spread two or more shapes along the horizontal or vertical axis so the gaps between neighbouring boxes are equal.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema.min(2),
    axis: z.enum(DISTRIBUTE_AXES),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "distribute", ids: input.ids, axis: input.axis },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
