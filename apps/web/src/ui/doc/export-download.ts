import { isRecord } from "@v2/contracts";

export type ExportSurface = "document" | "canvas";

export type ExportOutcome =
  | { state: "downloaded"; filename: string }
  | { state: "refused"; message: string }
  | { state: "failed"; message: string }
  | { state: "cancelled" };

type ExportSend = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type ExportSave = (blob: Blob, filename: string) => void;

const DEFAULT_FILENAME = "workspace";

const UNAVAILABLE = "The PDF could not be exported right now.";
const CONNECTION_REFUSED = "The PDF could not be exported. Check the connection and try again.";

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

function isAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted === true) return true;
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (isRecord(error) && error.name === "AbortError")
  );
}

function saveBlob(blob: Blob, filename: string): void {
  if (typeof document === "undefined") return;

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

export async function downloadExport({
  workspaceId,
  surface,
  signal,
  send = (input, init) => globalThis.fetch(input, init),
  save = saveBlob,
}: {
  workspaceId: string;
  surface: ExportSurface;
  signal?: AbortSignal;
  send?: ExportSend;
  save?: ExportSave;
}): Promise<ExportOutcome> {
  let response: Response;
  try {
    response = await send(exportUrl(workspaceId, surface), {
      method: "GET",
      headers: { accept: "application/pdf" },
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (isAbort(error, signal)) return { state: "cancelled" };
    return { state: "failed", message: CONNECTION_REFUSED };
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    if (response.status === 403) {
      return {
        state: "refused",
        message: messageOf(
          body,
          "PDF export is not included in this plan. Open Billing to upgrade.",
        ),
      };
    }
    return { state: "failed", message: messageOf(body, UNAVAILABLE) };
  }

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch (error) {
    if (isAbort(error, signal)) return { state: "cancelled" };
    return { state: "failed", message: CONNECTION_REFUSED };
  }

  const filename =
    filenameFromDisposition(response.headers.get("content-disposition")) ??
    `${DEFAULT_FILENAME}-${surface}.pdf`;
  save(blob, filename);
  return { state: "downloaded", filename };
}
