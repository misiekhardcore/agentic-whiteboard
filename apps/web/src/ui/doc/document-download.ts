import {
  CONNECTION_REFUSED,
  exportUrl,
  fetchExport,
  refusalOutcome,
  saveBlob,
} from "./export-download";
import type { ExportOutcome, SaveFile } from "./export-download";

export function filenameFromDisposition(header: string | null): string | null {
  if (header === null) return null;
  const match = /filename="?([^";]+)"?/i.exec(header);
  const filename = match?.[1]?.trim();
  return filename === undefined || filename.length === 0 ? null : filename;
}

export async function downloadDocument({
  workspaceId,
  signal,
  save = saveBlob,
}: {
  workspaceId: string;
  signal?: AbortSignal;
  save?: SaveFile;
}): Promise<ExportOutcome> {
  const fetched = await fetchExport(exportUrl(workspaceId, "document"), "application/pdf", signal);
  if ("outcome" in fetched) return fetched.outcome;

  const { response } = fetched;
  if (!response.ok) return refusalOutcome(response, "PDF");

  let blob: Blob;
  try {
    blob = await response.blob();
  } catch {
    if (signal?.aborted) return { state: "cancelled" };
    return { state: "failed", message: CONNECTION_REFUSED };
  }

  const filename =
    filenameFromDisposition(response.headers.get("content-disposition")) ??
    "workspace-document.pdf";
  save(blob, filename);
  return { state: "downloaded", filename };
}
