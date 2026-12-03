import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, shapeIdsSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.move`: shift a set by a delta; the room stores absolute positions. */
export const canvasMove = defineCapability<
  { workspaceId: string; idempotencyKey: string; ids: string[]; dx: number; dy: number },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.move",
  description:
    "Move shapes by a delta: dx and dy are in board units. The room turns the delta into absolute positions, so a board that applies it twice lands in the same place.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema,
    dx: z.number().finite().min(-100_000).max(100_000),
    dy: z.number().finite().min(-100_000).max(100_000),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "move", ids: input.ids, dx: input.dx, dy: input.dy },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
