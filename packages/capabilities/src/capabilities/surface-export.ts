import type { Refusal } from "@v2/contracts";

import type { ReadyContext } from "../absent-ports";
import { AGENT_CALL } from "../agent-answer";
import { upgradePath } from "../billing/credits";
import { can } from "../can";
import type { PdfImage, WorkspaceRecord } from "../context";
import { refusal } from "../result";
import { authorizedWorkspace } from "../workspace-access";

import { workspacePlanFor } from "./workspace-plan";

type ExportFormat = "PDF" | "SVG";

export type DocumentExportOutput = {
  filename: string;
  contentType: "application/pdf";
  body: ReadableStream<Uint8Array>;
};

export type CanvasExportOutput = {
  filename: string;
  title: string;
  archived: boolean;
};

export type SurfaceExportGate = {
  refusal: Refusal | null;
  organizationName: string | null;
};

export async function authorizeExportRead(
  context: ReadyContext,
  workspaceId: string,
): Promise<WorkspaceRecord | typeof AGENT_CALL | null> {
  if (context.actor.type === "agent") return AGENT_CALL;

  return authorizedWorkspace(context, workspaceId, "workspace_read");
}

export async function surfaceExportGate(
  context: ReadyContext,
  memberId: string,
  format: ExportFormat,
): Promise<SurfaceExportGate> {
  const { plan, audience, organizationName } = await workspacePlanFor(context, { memberId });

  if (plan.capabilities.pdfExport) return { refusal: null, organizationName };

  const upgrade = upgradePath(plan, audience);
  const plural = format === "PDF" ? "PDFs" : "SVGs";
  const wayOut = upgrade === null ? "" : ` Upgrade to ${upgrade.name} to export ${plural}.`;

  return {
    refusal: refusal(
      "forbidden",
      `${format} export is not included in the ${plan.name} plan.${wayOut}`,
      {
        hint:
          upgrade === null
            ? "Open Billing to change the plan."
            : `Open Billing and upgrade to ${upgrade.name} to export ${plural}.`,
      },
    ),
    organizationName,
  };
}

export function exportFilename(workspaceName: string, surface: "document" | "canvas"): string {
  const slug = workspaceName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");

  const extension = surface === "document" ? "pdf" : "svg";
  return `${slug.length === 0 ? "workspace" : slug}-${surface}.${extension}`;
}

export function imageLoaderFor(
  context: ReadyContext,
): (mediaId: string) => Promise<PdfImage | null> {
  return async (mediaId) => {
    const row = await context.mediaRows.findById(mediaId);
    if (row === null || !can(context.actor, "media_read", row)) return null;

    try {
      const stored = await context.media.read(row.storageKey);
      if (stored === null) return null;

      return {
        bytes: await new Response(stored.body).arrayBuffer(),
        contentType: stored.contentType,
      };
    } catch {
      return null;
    }
  };
}
