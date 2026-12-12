export type MediaUploadResult =
  { ok: true; id: string; url: string } | { ok: false; error: string };

export function mediaUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}`;
}

const CONNECTION_REFUSED = "The image could not be uploaded. Check the connection and try again.";

const NO_ANSWER = "The image could not be uploaded.";

export async function uploadImage({
  file,
  workspaceId,
  send = globalThis.fetch,
}: {
  file: File;
  workspaceId: string;
  send?: typeof globalThis.fetch;
}): Promise<MediaUploadResult> {
  const form = new FormData();
  form.set("workspaceId", workspaceId);
  form.set("file", file);

  let response: Response;
  try {
    response = await send("/api/media", { method: "POST", body: form, cache: "no-store" });
  } catch {
    return { ok: false, error: CONNECTION_REFUSED };
  }

  const body = (await response.json().catch(() => ({}))) as { id?: unknown; error?: unknown };

  if (!response.ok || typeof body.id !== "string") {
    return { ok: false, error: typeof body.error === "string" ? body.error : NO_ANSWER };
  }

  return { ok: true, id: body.id, url: mediaUrl(body.id) };
}
