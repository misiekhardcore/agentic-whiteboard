import { readAppConfig } from "@/src/server/config/appConfig";
import { requireActor } from "@/src/server/identity/actor";
import { realtimeTokenFor } from "@/src/server/realtime/token";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const session = await requireActor();
  const config = readAppConfig();

  const result = realtimeTokenFor({
    session:
      session === null
        ? null
        : { userId: session.actor.userId, organizationId: session.actor.organizationId },
    config: {
      url: config.supabase.browserUrl,
      key: config.supabase.browserKey,
      privateJwk: config.supabase.jwtPrivateKey,
    },
  });

  const headers = { "cache-control": "no-store" };

  return result.body === null
    ? new Response(null, { status: result.status, headers })
    : Response.json(result.body, { status: result.status, headers });
}
