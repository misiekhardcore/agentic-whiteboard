import { readAppConfig } from "@/src/server/config/appConfig";
import { requireActor } from "@/src/server/identity/actor";
import { realtimeTokenFor } from "@/src/server/realtime/token";

export const dynamic = "force-dynamic";

/**
 * The one thing a browser needs to open its channels: the stack's URL, the
 * browser-safe key, a token signed for this session and the topics it may join.
 *
 * Everything comes from the session, so the route has no input to tamper with.
 * A personalized answer is never cached.
 */
export async function GET(): Promise<Response> {
  const session = await requireActor();
  const config = readAppConfig();

  const result = realtimeTokenFor({
    session:
      session === null
        ? null
        : { userId: session.actor.userId, accountId: session.actor.accountId },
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
