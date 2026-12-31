import { MediaStorageError } from "@v2/contracts";
import type { MediaStoragePort } from "@v2/contracts";

const NO_STORE = { "cache-control": "no-store" } as const;

export type StoredMedia = {
  contentType: string;
  body: ReadableStream<Uint8Array>;
};

export function mediaResponse(media: StoredMedia): Response {
  return new Response(media.body, {
    headers: {
      "content-type": media.contentType,
      "content-disposition": "inline",
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=0, must-revalidate",
    },
  });
}

export function mediaNotFound(): Response {
  return Response.json(
    { error: "That image could not be found." },
    { status: 404, headers: NO_STORE },
  );
}

export async function deliverStoredMedia(
  media: MediaStoragePort | undefined,
  row: { storageKey: string; contentType: string },
): Promise<Response> {
  if (media === undefined) {
    return Response.json(
      { error: "This deployment does not store media." },
      { status: 503, headers: NO_STORE },
    );
  }

  try {
    const stored = await media.read(row.storageKey);
    if (stored === null) return mediaNotFound();

    return mediaResponse({ contentType: row.contentType, body: stored.body });
  } catch (error) {
    const message =
      error instanceof MediaStorageError
        ? error.message
        : "The image could not be stored right now.";
    return Response.json({ error: message }, { status: 503, headers: NO_STORE });
  }
}
