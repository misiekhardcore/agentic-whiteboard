import { isCanvasContent } from "@v2/contracts";
import type { Snapshot } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceRecord } from "../context";
import { defineCanvasCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor } from "./canvas-write";
import { authorizeExportRead, exportFilename, surfaceExportGate } from "./surface-export";
import type { SurfaceExportOutput } from "./surface-export";

export const exportCanvas = defineCanvasCapability<
  { workspaceId: string },
  SurfaceExportOutput,
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "export_canvas",
  description: "Export the workspace canvas to an SVG, when the plan includes export.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizeExportRead(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS.export_canvas);

    const gated = await surfaceExportGate(context, context.actor.memberId, "SVG");
    if (gated !== null) return gated;

    let snapshot: Snapshot;
    try {
      snapshot = await context.rooms.snapshot(canvasRoomFor(workspace));
    } catch {
      return refusal("unavailable", "The canvas is unavailable right now.");
    }

    if (!isCanvasContent(snapshot.content)) {
      return refusal("unavailable", "The canvas service returned no readable shapes.");
    }

    try {
      const body = await context.exporter.canvas({
        title: workspace.name,
        archived: workspace.archived,
        canvas: snapshot.content,
      });

      return success<SurfaceExportOutput>({
        filename: exportFilename(workspace.name, "canvas"),
        contentType: "image/svg+xml",
        body,
      });
    } catch {
      return refusal("unavailable", "The canvas could not be exported right now.");
    }
  },
});
