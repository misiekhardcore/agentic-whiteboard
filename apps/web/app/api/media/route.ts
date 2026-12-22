import { invoke, mediaCreate } from "@v2/capabilities";
import { MAX_MEDIA_BYTES } from "@v2/contracts";
import { refusalHttp } from "@v2/http/app";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

function refusal(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function POST(request: Request): Promise<Response> {
  const session = await requireActor();
  if (session === null) return refusal("Sign in to add a file.", 401);

  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (
    Number.isFinite(declaredLength) &&
    declaredLength > MAX_MEDIA_BYTES + MULTIPART_OVERHEAD_BYTES
  ) {
    return refusal("That image is larger than 10 MB.", 413);
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return refusal("That upload could not be read.", 400);
  }

  const workspaceId = form.get("workspaceId");
  if (typeof workspaceId !== "string" || workspaceId.length === 0) {
    return refusal("Name the workspace this file is for.", 400);
  }

  const file = form.get("file");
  if (!(file instanceof File)) return refusal("Attach the file to store.", 400);

  const result = await invoke(mediaCreate, capabilityContext(session, request.headers), {
    workspaceId,
    contentType: file.type,
    bytes: await file.arrayBuffer(),
  });

  if (!result.ok) {
    const reply = refusalHttp(result);
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json({ id: result.id }, { status: 201, headers: NO_STORE });
}
