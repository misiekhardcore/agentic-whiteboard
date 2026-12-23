import { invoke, mediaDelete, mediaRead } from "@v2/capabilities";
import { refusalHttp } from "@v2/http/app";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

function refusal(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) return refusal("Sign in to open this file.", 401);

  const { id } = await params;

  const result = await invoke(mediaRead, capabilityContext(session, request.headers), { id });

  if (!result.ok) {
    const reply = refusalHttp(result);
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return new Response(result.body, {
    headers: {
      "content-type": result.contentType,
      "content-disposition": "inline",
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=0, must-revalidate",
    },
  });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) return refusal("Sign in to remove this file.", 401);

  const { id } = await params;

  const result = await invoke(mediaDelete, capabilityContext(session, request.headers), { id });

  if (!result.ok) {
    const reply = refusalHttp(result);
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return new Response(null, { status: 204 });
}
