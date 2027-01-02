import { isRecord } from "@v2/contracts";

export type ExportSurface = "document" | "canvas";

export type CanvasSvgRender = () => Promise<string | null>;

export type ExportOutcome =
  | { state: "downloaded"; filename: string }
  | { state: "refused"; message: string }
  | { state: "failed"; message: string }
  | { state: "cancelled" };

type ExportSend = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type ExportSave = (blob: Blob, filename: string) => void;

const UNAVAILABLE = "The file could not be exported right now.";
const CONNECTION_REFUSED = "The file could not be exported. Check the connection and try again.";

export function exportUrl(workspaceId: string, surface: ExportSurface): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/export/${surface}`;
}

export function filenameFromDisposition(header: string | null): string | null {
  if (header === null) return null;
  const match = /filename="?([^";]+)"?/i.exec(header);
  const filename = match?.[1]?.trim();
  return filename === undefined || filename.length === 0 ? null : filename;
}

function messageOf(body: unknown, fallback: string): string {
  return isRecord(body) && typeof body.error === "string" && body.error.length > 0
    ? body.error
    : fallback;
}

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

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

async function fetchExport(
  url: string,
  accept: string,
  signal: AbortSignal | undefined,
  send: ExportSend,
): Promise<{ response: Response } | { outcome: ExportOutcome }> {
  try {
    const response = await send(url, {
      method: "GET",
      headers: { accept },
      cache: "no-store",
      signal,
    });
    return { response };
  } catch {
    if (signal?.aborted === true) return { outcome: { state: "cancelled" } };
    return { outcome: { state: "failed", message: CONNECTION_REFUSED } };
  }
}

async function refusalOutcome(response: Response, label: "PDF" | "SVG"): Promise<ExportOutcome> {
  const body: unknown = await response.json().catch(() => null);
  if (response.status === 403) {
    return {
      state: "refused",
      message: messageOf(
        body,
        `${label} export is not included in this plan. Open Billing to upgrade.`,
      ),
    };
  }
  return { state: "failed", message: messageOf(body, UNAVAILABLE) };
}

async function downloadDocument({
  workspaceId,
  signal,
  send,
  save,
}: {
  workspaceId: string;
  signal?: AbortSignal;
  send: ExportSend;
  save: ExportSave;
}): Promise<ExportOutcome> {
  const fetched = await fetchExport(
    exportUrl(workspaceId, "document"),
    "application/pdf",
    signal,
    send,
  );
  if ("outcome" in fetched) return fetched.outcome;

  const { response } = fetched;
  if (!response.ok) return refusalOutcome(response, "PDF");

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    if (signal?.aborted === true) return { state: "cancelled" };
    return { state: "failed", message: CONNECTION_REFUSED };
  }

  const filename =
    filenameFromDisposition(response.headers.get("content-disposition")) ??
    "workspace-document.pdf";
  save(blob, filename);
  return { state: "downloaded", filename };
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

async function downloadCanvas({
  workspaceId,
  signal,
  renderSvg,
  send,
  save,
}: {
  workspaceId: string;
  signal?: AbortSignal;
  renderSvg?: CanvasSvgRender;
  send: ExportSend;
  save: ExportSave;
}): Promise<ExportOutcome> {
  const fetched = await fetchExport(
    exportUrl(workspaceId, "canvas"),
    "application/json",
    signal,
    send,
  );
  if ("outcome" in fetched) return fetched.outcome;

  const { response } = fetched;
  if (!response.ok) return refusalOutcome(response, "SVG");

  const descriptor = descriptorOf(await response.json().catch(() => null));
  if (descriptor === null) return { state: "failed", message: UNAVAILABLE };
  if (signal?.aborted === true) return { state: "cancelled" };
  if (renderSvg === undefined) return { state: "failed", message: UNAVAILABLE };

  let canvas: string | null;
  try {
    canvas = await renderSvg();
  } catch {
    return { state: "failed", message: UNAVAILABLE };
  }
  if (signal?.aborted === true) return { state: "cancelled" };

  const svg = nameCanvasSvg(canvas, descriptor.title, descriptor.archived);
  save(new Blob([svg], { type: "image/svg+xml" }), descriptor.filename);
  return { state: "downloaded", filename: descriptor.filename };
}

export function downloadExport({
  workspaceId,
  surface,
  signal,
  renderSvg,
  send = (input, init) => globalThis.fetch(input, init),
  save = saveBlob,
}: {
  workspaceId: string;
  surface: ExportSurface;
  signal?: AbortSignal;
  renderSvg?: CanvasSvgRender;
  send?: ExportSend;
  save?: ExportSave;
}): Promise<ExportOutcome> {
  if (surface === "canvas") {
    return downloadCanvas({ workspaceId, signal, renderSvg, send, save });
  }

  return downloadDocument({ workspaceId, signal, send, save });
}
