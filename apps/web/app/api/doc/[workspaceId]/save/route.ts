import { docSave, invoke } from "@v2/capabilities";

import { capabilityContext } from "@/src/server/capability-context";
import { requireActor } from "@/src/server/identity/actor";
import { statusOf } from "@/src/server/refusal-status";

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
    return Response.json(
      { error: result.error, code: result.code },
      { status: statusOf(result.code), headers: NO_STORE },
    );
  }

  return Response.json({ ok: true, revision: result.revision }, { headers: NO_STORE });
}
