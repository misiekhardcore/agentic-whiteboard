import { isRecord } from "@v2/contracts";

import { UNAVAILABLE, exportUrl, fetchExport, refusalOutcome, saveBlob } from "./export-download";
import type { ExportOutcome, SaveFile } from "./export-download";

export type CanvasSvgRender = () => Promise<string | null>;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function nameCanvasSvg(svg: string | null, title: string, archived: boolean): string {
  const label = archived ? `${title} — Archived — read-only copy` : title;
  const name = `<title>${escapeXml(label)}</title>`;
  if (svg === null) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="140">${name}<rect width="480" height="140" fill="none" stroke="#d1d5db"/></svg>`;
  }
  return svg.replace(/<svg\b[^>]*>/, (open) => `${open}${name}`);
}

function descriptorOf(
  body: unknown,
): { filename: string; title: string; archived: boolean } | null {
  if (!isRecord(body)) return null;
  if (typeof body.filename !== "string" || body.filename.length === 0) return null;
  if (typeof body.title !== "string") return null;
  if (typeof body.archived !== "boolean") return null;

  return { filename: body.filename, title: body.title, archived: body.archived };
}

export async function downloadCanvas({
  workspaceId,
  signal,
  renderSvg,
  save = saveBlob,
}: {
  workspaceId: string;
  signal?: AbortSignal;
  renderSvg?: CanvasSvgRender;
  save?: SaveFile;
}): Promise<ExportOutcome> {
  const fetched = await fetchExport(exportUrl(workspaceId, "canvas"), "application/json", signal);
  if ("outcome" in fetched) return fetched.outcome;

  const { response } = fetched;
  if (!response.ok) return refusalOutcome(response, "SVG");

  const descriptor = descriptorOf(await response.json().catch(() => null));
  if (descriptor === null) return { state: "failed", message: UNAVAILABLE };
  if (signal?.aborted) return { state: "cancelled" };
  if (renderSvg === undefined) return { state: "failed", message: UNAVAILABLE };

  let canvas: string | null;
  try {
    canvas = await renderSvg();
  } catch {
    return { state: "failed", message: UNAVAILABLE };
  }
  if (signal?.aborted) return { state: "cancelled" };

  const svg = nameCanvasSvg(canvas, descriptor.title, descriptor.archived);
  save(new Blob([svg], { type: "image/svg+xml" }), descriptor.filename);
  return { state: "downloaded", filename: descriptor.filename };
}
