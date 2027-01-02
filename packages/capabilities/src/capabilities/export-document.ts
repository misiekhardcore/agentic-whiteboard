import { isDocProjection } from "@v2/contracts";
import type { Snapshot } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { WorkspaceRecord } from "../context";
import { defineDocCapability } from "../define";
import { refusal, success } from "../result";

import {
  authorizeExportRead,
  exportFilename,
  imageLoaderFor,
  surfaceExportGate,
} from "./surface-export";
import type { DocumentExportOutput } from "./surface-export";

export const exportDocument = defineDocCapability<
  { workspaceId: string },
  DocumentExportOutput,
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "export_document",
  description: "Export the workspace document to a PDF, when the plan includes PDF export.",
  input: z.object({ workspaceId: z.string().min(1) }),
  authorize: (context, input) => authorizeExportRead(context, input.workspaceId),
  run: async (context, _input, workspace) => {
    if (workspace === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS.export_document);

    const gated = await surfaceExportGate(context, context.actor.memberId, "PDF");
    if (gated.refusal !== null) return gated.refusal;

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
      const body = context.exporter.document({
        title: workspace.name,
        organizationName: gated.organizationName,
        archived: workspace.archived,
        document: snapshot.content,
        loadImage: imageLoaderFor(context),
      });

      return success<DocumentExportOutput>({
        filename: exportFilename(workspace.name, "document"),
        contentType: "application/pdf",
        body,
      });
    } catch {
      return refusal("unavailable", "The document could not be exported right now.");
    }
  },
});
