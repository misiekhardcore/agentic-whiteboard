import { isRecord } from "@v2/contracts";

export type ExportSurface = "document" | "canvas";

export type ExportOutcome =
  | { state: "downloaded"; filename: string }
  | { state: "refused"; message: string }
  | { state: "failed"; message: string }
  | { state: "cancelled" };

export type SaveFile = (blob: Blob, filename: string) => void;

export const UNAVAILABLE = "The file could not be exported right now.";
export const CONNECTION_REFUSED =
  "The file could not be exported. Check the connection and try again.";

export function exportUrl(workspaceId: string, surface: ExportSurface): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/export/${surface}`;
}

function messageOf(body: unknown, fallback: string): string {
  return isRecord(body) && typeof body.error === "string" && body.error.length > 0
    ? body.error
    : fallback;
}

export function saveBlob(blob: Blob, filename: string): void {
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

export async function fetchExport(
  url: string,
  accept: string,
  signal: AbortSignal | undefined,
): Promise<{ response: Response } | { outcome: ExportOutcome }> {
  try {
    const response = await globalThis.fetch(url, {
      method: "GET",
      headers: { accept },
      cache: "no-store",
      signal,
    });
    return { response };
  } catch {
    if (signal?.aborted) return { outcome: { state: "cancelled" } };
    return { outcome: { state: "failed", message: CONNECTION_REFUSED } };
  }
}

export async function refusalOutcome(
  response: Response,
  label: "PDF" | "SVG",
): Promise<ExportOutcome> {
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
