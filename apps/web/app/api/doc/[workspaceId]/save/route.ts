import { docSave, invoke } from "@v2/capabilities";
import { refusalHttp } from "@v2/http/app";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";

const NO_STORE = { "cache-control": "no-store" };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ workspaceId: string }> },
): Promise<Response> {
  const session = await requireActor();
  if (session === null) {
    return Response.json({ error: "Sign in to save this document." }, { status: 401 });
  }

  const { workspaceId } = await params;

  const result = await invoke(docSave, capabilityContext(session, request.headers), {
    workspaceId,
  });

  if (!result.ok) {
    const reply = refusalHttp(result);
    return Response.json(reply.body, { status: reply.status, headers: NO_STORE });
  }

  return Response.json({ ok: true, revision: result.revision }, { headers: NO_STORE });
}
