import { Hono } from "hono";

import { listConversations, loadConversationSet } from "@/lib/ai/thread/conversations";
import { CONVERSATION_HISTORY_LIMIT, type ConversationHistoryEntry } from "@/lib/ai/thread/rules";
import { runDashboardTurn } from "@/lib/ai/thread/turn";
import { getSessionAccount } from "@/lib/identity/account";
import { readPersonalSettings } from "@/lib/identity/settings";

const agent = new Hono()
  .get("/conversations", async (c) => {
    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to see your conversations." }, 401);
    }

    const conversations = await listConversations(
      {
        userId: account.session.user.id,
        organizationId: account.activeOrganizationId,
      },
      CONVERSATION_HISTORY_LIMIT,
    );

    return c.json({
      conversations: conversations.map((conversation): ConversationHistoryEntry => ({
        id: conversation.id,
        title: conversation.title,
        updatedAt: conversation.updatedAt.toISOString(),
      })),
    });
  })
  .get("/conversations/view", async (c) => {
    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to open a conversation." }, 401);
    }

    const userId = account.session.user.id;
    const requested = new URL(c.req.url).searchParams.get("conversation") ?? undefined;

    const [conversationSet, settings] = await Promise.all([
      loadConversationSet({
        owner: { userId, organizationId: account.activeOrganizationId },
        requested,
      }),
      readPersonalSettings(userId),
    ]);

    const payload = {
      conversationId: conversationSet.conversationId,
      messages: conversationSet.messages,
      canRetry: conversationSet.canRetry,
      conversations: conversationSet.conversations.map((conversation) => ({
        id: conversation.id,
        title: conversation.title,
        updatedAt: conversation.updatedAt.toISOString(),
      })),
      readAloud: settings.readAloud,
      readAloudVoice: settings.readAloudVoice,
    };

    return c.json(payload);
  })
  .post("/prompts", async (c) => {
    const account = await getSessionAccount();
    if (!account) {
      return c.json({ error: "Sign in to send a prompt." }, 401);
    }

    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json({ error: "Send the conversation as JSON." }, 400);
    }

    return runDashboardTurn({ payload, account, signal: c.req.raw.signal });
  });

export { agent };
