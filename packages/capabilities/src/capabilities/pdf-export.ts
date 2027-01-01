import type { Refusal } from "@v2/contracts";

import type { ReadyContext } from "../absent-ports";
import { AGENT_CALL } from "../agent-answer";
import { planInEffect } from "../billing/access";
import { upgradePath } from "../billing/credits";
import { can } from "../can";
import type { PdfImage, WorkspaceRecord } from "../context";
import { refusal } from "../result";
import { authorizedWorkspace } from "../workspace-access";

export async function authorizeExportRead(
  context: ReadyContext,
  workspaceId: string,
): Promise<WorkspaceRecord | typeof AGENT_CALL | null> {
  if (context.actor.type === "agent") return AGENT_CALL;

  return authorizedWorkspace(context, workspaceId, "workspace_read");
}

export async function pdfExportGate(
  context: ReadyContext,
  memberId: string,
): Promise<Refusal | null> {
  const billing = await context.billing.context({ memberId });
  const records =
    billing === null
      ? null
      : await context.billing.records({ owner: billing.owner, memberId: billing.memberId });
  const plan = planInEffect(records?.entitlement ?? null);

  if (plan.capabilities.pdfExport) return null;

  const audience = billing?.owner.ownerType ?? "person";
  const upgrade = upgradePath(plan, audience);
  const wayOut = upgrade === null ? "" : ` Upgrade to ${upgrade.name} to export PDFs.`;

  return refusal("forbidden", `PDF export is not included in the ${plan.name} plan.${wayOut}`, {
    hint:
      upgrade === null
        ? "Open Billing to change the plan."
        : `Open Billing and upgrade to ${upgrade.name} to export PDFs.`,
  });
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

  return `${slug.length === 0 ? "workspace" : slug}-${surface}.pdf`;
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<ArrayBuffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  let next = await reader.read();
  while (!next.done) {
    chunks.push(next.value);
    total += next.value.byteLength;
    next = await reader.read();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return merged.buffer;
}

export function imageLoaderFor(
  context: ReadyContext,
): (mediaId: string) => Promise<PdfImage | null> {
  return async (mediaId) => {
    const row = await context.mediaRows.findById(mediaId);
    if (row === null) return null;
    if (!can(context.actor, "media_read", row)) return null;

    try {
      const stored = await context.media.read(row.storageKey);
      if (stored === null) return null;

      return { bytes: await bytesOf(stored.body), contentType: stored.contentType };
    } catch {
      return null;
    }
  };
}
