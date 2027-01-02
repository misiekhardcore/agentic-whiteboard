import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceRecord } from "../context";
import { defineCanvasCapability } from "../define";
import { refusal, success } from "../result";

import { authorizeExportRead, exportFilename, surfaceExportGate } from "./surface-export";
import type { CanvasExportOutput } from "./surface-export";

export const exportCanvas = defineCanvasCapability<
  { workspaceId: string },
  CanvasExportOutput,
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "export_canvas",
  description: "Export the workspace canvas to an SVG, when the plan includes export.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizeExportRead(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS.export_canvas);

    const gated = await surfaceExportGate(context, context.actor.memberId, "SVG");
    if (gated.refusal !== null) return gated.refusal;

    return success<CanvasExportOutput>({
      filename: exportFilename(workspace.name, "canvas"),
      title: workspace.name,
      archived: workspace.archived,
    });
  },
});
