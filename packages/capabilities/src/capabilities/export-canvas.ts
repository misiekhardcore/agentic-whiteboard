import { isCanvasContent } from "@v2/contracts";
import type { Snapshot } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceRecord } from "../context";
import { defineCanvasCapability } from "../define";
import { refusal, success } from "../result";

import { canvasRoomFor } from "./canvas-write";
import type { PdfExportOutput } from "./export-document";
import { authorizeExportRead, exportFilename, imageLoaderFor, pdfExportGate } from "./pdf-export";

export const exportCanvas = defineCanvasCapability<
  { workspaceId: string },
  PdfExportOutput,
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "export_canvas",
  description: "Export the workspace canvas to a PDF, when the plan includes PDF export.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizeExportRead(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS.export_canvas);

    const gated = await pdfExportGate(context, context.actor.memberId);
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
      const body = await context.pdf.canvas({
        title: workspace.name,
        archived: workspace.archived,
        canvas: snapshot.content,
        loadImage: imageLoaderFor(context),
      });

      return success<PdfExportOutput>({
        filename: exportFilename(workspace.name, "canvas"),
        contentType: "application/pdf",
        body,
      });
    } catch {
      return refusal("unavailable", "The canvas could not be exported right now.");
    }
  },
});
