import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import {
  ALIGN_EDGES,
  applyCanvasVerb,
  canvasVerbOutputSchema,
  shapeIdsSchema,
} from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.align`: align a set against its own bounding box. */
export const canvasAlign = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    ids: string[];
    edge: (typeof ALIGN_EDGES)[number];
  },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.align",
  description:
    "Align two or more shapes on an edge of the box around them: left, right, top, bottom, center-horizontal or center-vertical.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema.min(2),
    edge: z.enum(ALIGN_EDGES),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "align", ids: input.ids, edge: input.edge },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
