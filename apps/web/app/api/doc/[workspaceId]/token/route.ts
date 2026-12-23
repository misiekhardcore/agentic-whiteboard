import { refusalHttp } from "@v2/http/app";

import { resolveDocService } from "@/src/server/doc-service";
import { loadDocSession } from "@/src/server/doc-session";
import { requireActor } from "@/src/server/identity/actor";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to open this document." }, { status: 401 });
  }

  const { workspaceId } = await params;

  const docSession = await loadDocSession({
    workspaceId,
    session,
    headers: request.headers,
    service: resolveDocService(),
  });

  if (docSession.state === "unavailable") {
    return Response.json({ error: docSession.message }, { status: 503 });
  }

  if (docSession.state === "refused") {
    const reply = refusalHttp({ code: docSession.code, error: docSession.message });
    return Response.json(reply.body, { status: reply.status });
  }

  return Response.json(docSession.connection, { headers: { "cache-control": "no-store" } });
}
