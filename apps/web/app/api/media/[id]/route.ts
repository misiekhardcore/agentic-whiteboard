import { invoke, mediaDelete, mediaRead } from "@v2/capabilities";

import { getDependencies } from "@/src/server/dependencies";
import { requireActor } from "@/src/server/identity/actor";
import { statusOf } from "@/src/server/refusal-status";

const NO_STORE = { "cache-control": "no-store" };

function refusal(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: NO_STORE });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) return refusal("Sign in to open this file.", 401);

  const { id } = await params;

  const result = await invoke(mediaRead, { actor: session.actor, ...getDependencies() }, { id });

  if (!result.ok) return refusal(result.error, statusOf(result.code));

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
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) return refusal("Sign in to remove this file.", 401);

  const { id } = await params;

  const result = await invoke(mediaDelete, { actor: session.actor, ...getDependencies() }, { id });

  if (!result.ok) return refusal(result.error, statusOf(result.code));

  return new Response(null, { status: 204 });
}
