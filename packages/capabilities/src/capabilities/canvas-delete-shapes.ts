import { CANVAS_ID_PATTERN, canvasShapeId } from "@v2/contracts";
import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { writeCanvas } from "./canvas-write";
import type { CanvasWriteOutcome } from "./canvas-write";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * tldraw's `deleteShapes`: the batch names shapes that exist. A batch that
 * names one twice, or one that is not on the board, writes nothing.
 */
export const canvasDeleteShapes = defineCapability<
  { workspaceId: string; idempotencyKey: string; ids: string[] },
  CanvasWriteOutcome & { shapeIds: string[] },
  WorkspaceRecord
>({
  name: "canvas.delete-shapes",
  description:
    "Delete shapes from a workspace canvas by id. Deleting a shape that is not on the board refuses the whole batch.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: z.array(z.string().regex(CANVAS_ID_PATTERN)).min(1).max(50),
  }),
  output: z.object({
    revision: z.string(),
    applied: z.number().int(),
    shapeIds: z.array(z.string()),
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const shapeIds = input.ids.map(canvasShapeId);

    const result = await writeCanvas(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      ops: [{ kind: "delete-shapes", payload: { shapeIds } }],
    });

    if (!result.ok) return result;

    return success({ revision: result.revision, applied: result.applied, shapeIds });
  },
});
