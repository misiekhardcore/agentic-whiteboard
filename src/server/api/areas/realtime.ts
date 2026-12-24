import { Hono } from "hono";

import { getSessionAccount } from "@/lib/identity/account";
import { mintRealtimeToken } from "@/lib/identity/realtimeToken";
import { changeChannels } from "@/lib/shared/changes";

const realtime = new Hono();

realtime.get("/token", async (c) => {
  const account = await getSessionAccount();
  if (!account) {
    return c.json({ error: "Sign in to receive updates." }, 401);
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const secret = process.env.JWT_SECRET?.trim();

  if (!url || !key || !secret) {
    return new Response(null, { status: 204 });
  }

  const userId = account.session.user.id;
  const channels = changeChannels({
    userId,
    organizationId: account.activeOrganizationId,
  });

  return c.json(
    {
      url,
      key,
      token: mintRealtimeToken({ userId, secret }),
      topics: [channels.person, ...(channels.organization ? [channels.organization] : [])],
    },
    200,
    { "cache-control": "no-store" },
  );
});

export { realtime };
