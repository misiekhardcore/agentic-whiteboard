import { isDocProjection } from "@v2/contracts";
import type { Snapshot } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";
import { refusal, success } from "../result";

import { authorizeExportRead, exportFilename, imageLoaderFor, pdfExportGate } from "./pdf-export";

export type PdfExportOutput = {
  filename: string;
  contentType: "application/pdf";
  body: ReadableStream<Uint8Array>;
};

export const exportDocument = defineDocCapability<
  { workspaceId: string },
  PdfExportOutput,
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "export_document",
  description: "Export the workspace document to a PDF, when the plan includes PDF export.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizeExportRead(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS.export_document);

    const gated = await pdfExportGate(context, context.actor.memberId);
    if (gated !== null) return gated;

    let snapshot: Snapshot;
    try {
      snapshot = await context.rooms.snapshot({
        kind: "doc",
        id: workspace.docRoomId,
        organizationId: workspace.organizationId,
      });
    } catch {
      return refusal("unavailable", "The document is unavailable right now.");
    }

    if (!isDocProjection(snapshot.content)) {
      return refusal("unavailable", "The document service returned no readable content.");
    }

    try {
      const body = await context.pdf.document({
        title: workspace.name,
        archived: workspace.archived,
        document: snapshot.content,
        loadImage: imageLoaderFor(context),
      });

      return success<PdfExportOutput>({
        filename: exportFilename(workspace.name, "document"),
        contentType: "application/pdf",
        body,
      });
    } catch {
      return refusal("unavailable", "The document could not be exported right now.");
    }
  },
});
