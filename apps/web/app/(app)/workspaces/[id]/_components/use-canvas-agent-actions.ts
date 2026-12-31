"use client";

import { canvasBindingName, canvasShapeName } from "@v2/contracts";
import { useEffect, useRef } from "react";
import type { Editor } from "tldraw";
import { createBindingId, createShapeId } from "tldraw";

import type { CanvasActionsValue } from "@/src/ui/chat/CanvasActions";

const HINT_MS = 600;

export function useCanvasAgentActions(
  editor: Editor | null,
  container: HTMLDivElement | null,
  readOnly: boolean,
  bridge: CanvasActionsValue | null,
): void {
  const applied = useRef(new Set<string>());

  useEffect(() => {
    if (editor === null || bridge === null) return;

    const { actions, ack } = bridge;
    if (actions.length === 0) applied.current.clear();

    for (const action of actions) {
      if (applied.current.has(action.id)) continue;
      applied.current.add(action.id);

      if (readOnly || editor.getIsReadonly()) continue;

      try {
        const removedShapes = action.records.remove
          .filter((id) => id.startsWith("shape:"))
          .map((id) => createShapeId(canvasShapeName(id)));
        const removedBindings = action.records.remove
          .filter((id) => id.startsWith("binding:"))
          .map((id) => createBindingId(canvasBindingName(id)));

        editor.run(() => {
          editor.deleteBindings(removedBindings);
          editor.deleteShapes(removedShapes);
          editor.store.put([...action.records.shapes, ...action.records.bindings]);
        });

        const shapeIds = action.records.shapes.flatMap((shape) =>
          typeof shape === "object" &&
          shape !== null &&
          "id" in shape &&
          typeof shape.id === "string"
            ? [createShapeId(canvasShapeName(shape.id))]
            : [],
        );
        if (shapeIds.length > 0) {
          editor.setHintingShapes(shapeIds);
          container?.setAttribute("data-agent-action", "applied");
          window.setTimeout(() => {
            editor.setHintingShapes([]);
            container?.removeAttribute("data-agent-action");
          }, HINT_MS);
        }

        if (action.revision !== undefined) ack(action.id, action.revision);
      } catch (error) {
        console.error("[canvas] the agent's action could not be applied", error);
      }
    }
  }, [bridge, container, editor, readOnly]);
}
