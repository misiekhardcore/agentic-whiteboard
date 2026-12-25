import { isRecord } from "@v2/contracts";

import { apiClient, apiOutcome } from "@/src/api/client";

export type MediaUploadResult =
  { ok: true; id: string; url: string } | { ok: false; error: string };

export function mediaUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}`;
}

const CONNECTION_REFUSED = "The image could not be uploaded. Check the connection and try again.";

const NO_ANSWER = "The image could not be uploaded.";

function readUploadedId(body: unknown): { id: string } | null {
  return isRecord(body) && typeof body.id === "string" ? { id: body.id } : null;
}

export async function uploadImage({
  file,
  workspaceId,
  send,
}: {
  file: File;
  workspaceId: string;
  send?: typeof globalThis.fetch;
}): Promise<MediaUploadResult> {
  const form = new FormData();
  form.set("workspaceId", workspaceId);
  form.set("file", file);

  const outcome = await apiOutcome(
    () =>
      apiClient({ fetch: send }).api.media.$post(
        { form: { workspaceId, file } },
        { init: { cache: "no-store" } },
      ),
    readUploadedId,
    NO_ANSWER,
  );

  if (!outcome.ok) {
    return {
      ok: false,
      error: outcome.status === 0 ? CONNECTION_REFUSED : outcome.error,
    };
  }

  return { ok: true, id: outcome.id, url: mediaUrl(outcome.id) };
}
