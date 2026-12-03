import { createCanvasArrowBinding } from "@v2/contracts";
import { z } from "zod";

import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

import { createBindingSchema, writeCanvas } from "./canvas-write";
import type { CanvasWriteOutcome } from "./canvas-write";
import { idempotencyKeySchema } from "./doc-write";
import { authorizeWorkspaceWrite } from "./workspace-write";

/**
 * tldraw's arrow bindings: one arrow end attaches to one shape, and the binding
 * is the record that keeps the arrow on the shape when the shape moves. The
 * binding's id is derived from the arrow and the end, so a replay collides with
 * the binding that already exists rather than attaching a second one.
 */
export const canvasCreateBindings = defineCapability<
  {
    workspaceId: string;
    idempotencyKey: string;
    bindings: z.infer<typeof createBindingSchema>[];
  },
  CanvasWriteOutcome & { bindingIds: string[] },
  WorkspaceRecord
>({
  name: "canvas.create-bindings",
  description:
    "Attach an arrow's start or end to a shape so the arrow follows it. Each binding names an arrow shape, a target shape and one arrow end; the binding id is derived from the arrow and the end, and a batch naming an arrow that is not on the board writes nothing.",
  effect: "write",
  callers: ["human", "agent"],
  tool: { kind: "tool", runSupplies: ["workspaceId"] },
  input: z.object({
    workspaceId: z.string().min(1),
    idempotencyKey: idempotencyKeySchema,
    bindings: z.array(createBindingSchema).min(1).max(50),
  }),
  output: z.object({
    revision: z.string(),
    applied: z.number().int(),
    bindingIds: z.array(z.string()),
  }),
  authorize: (context, input) => authorizeWorkspaceWrite(context, input.workspaceId),
  run: async (context, input, workspace) => {
    const bindings = input.bindings.map((binding) => createCanvasArrowBinding(binding));

    const result = await writeCanvas(context, workspace, {
      idempotencyKey: input.idempotencyKey,
      ops: [{ kind: "create-bindings", payload: { bindings } }],
    });

    if (!result.ok) return result;

    return success({
      revision: result.revision,
      applied: result.applied,
      bindingIds: bindings.map((binding) => binding.id),
    });
  },
});
