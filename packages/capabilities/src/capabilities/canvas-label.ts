import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { applyCanvasVerb, canvasVerbOutputSchema, shapeIdsSchema } from "./canvas-verb";
import type { CanvasVerbOutcome } from "./canvas-verb";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/** `canvas.label`: set the same text on each named shape. */
export const canvasLabel = defineCapability<
  { workspaceId: string; idempotencyKey: string; ids: string[]; text: string },
  CanvasVerbOutcome,
  WorkspaceRecord
>({
  name: "canvas.label",
  description:
    "Set the text on existing shapes, one text for every shape named. Use it to title a card, caption a note or label an arrow.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId", "idempotencyKey"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    ids: shapeIdsSchema,
    text: z.string().min(1).max(10_000),
  }),
  output: canvasVerbOutputSchema,
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const result = await applyCanvasVerb(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      payload: { kind: "label", ids: input.ids, text: input.text },
    });

    if (!result.ok) return result;

    return success({ ...result, shapeIds: input.ids });
  },
});
