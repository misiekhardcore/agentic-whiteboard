import { expect, test } from "@playwright/test";

import {
  REAL_AGENT_CHAT_MODEL,
  REAL_AGENT_CHAT_REPLY,
  REAL_AGENT_CHAT_TOKENS,
  REAL_AGENT_TITLE_MODEL,
  REAL_AGENT_TITLE_TOKENS,
} from "./agent-usage";
import { queryDb, signUp } from "./support";

type UsageEventRow = {
  organization_id: string;
  member_id: string;
  conversation_id: string;
  run_id: string | null;
  message_id: string | null;
  use_case: string;
  provider: string;
  model: string;
  model_source: string;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  latency_ms: number;
  status: string;
  error_reason: string | null;
};

async function personalMembership(email: string): Promise<{ userId: string; memberId: string }> {
  const rows = await queryDb<{ user_id: string; member_id: string }>(
    `select u.id as user_id, m.id as member_id
       from "user" u
       join member m on m.user_id = u.id and m.organization_id = u.id
      where u.email = $1`,
    [email],
  );

  const row = rows[0];
  if (row === undefined) throw new Error(`No personal membership for ${email}.`);
  return { userId: row.user_id, memberId: row.member_id };
}

async function usageEvents(organizationId: string): Promise<UsageEventRow[]> {
  return queryDb<UsageEventRow>(
    `select organization_id, member_id, conversation_id, run_id, message_id, use_case,
            provider, model, model_source, input_tokens, output_tokens, cached_tokens,
            latency_ms, status, error_reason
       from llm_usage_event
      where organization_id = $1
      order by created_at asc`,
    [organizationId],
  );
}

test("a chat turn with the real agent records one chat row and one title row", async ({ page }) => {
  test.setTimeout(180_000);

  const person = await signUp(page, "Uma Usage");
  const { userId, memberId } = await personalMembership(person.email);

  await page.goto("/workspaces");
  await page.getByRole("button", { name: "Create your first workspace" }).click();
  await page.getByLabel("Workspace name").fill("Usage ledger");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  await page.getByLabel("Message the agent").fill("What is in this workspace?");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByTestId("chat-panel")).toContainText(REAL_AGENT_CHAT_REPLY, {
    timeout: 120_000,
  });

  await expect
    .poll(async () => (await usageEvents(userId)).map((row) => row.use_case).sort(), {
      timeout: 120_000,
    })
    .toEqual(["chat", "chat", "title"]);

  const events = await usageEvents(userId);
  const chats = events.filter((row) => row.use_case === "chat");
  const title = events.find((row) => row.use_case === "title");

  expect(chats).toHaveLength(2);
  for (const chat of chats) {
    expect(chat).toMatchObject({
      organization_id: userId,
      member_id: memberId,
      use_case: "chat",
      provider: "openai",
      model: REAL_AGENT_CHAT_MODEL,
      model_source: "deployment",
      input_tokens: REAL_AGENT_CHAT_TOKENS.input,
      output_tokens: REAL_AGENT_CHAT_TOKENS.output,
      cached_tokens: REAL_AGENT_CHAT_TOKENS.cached,
      status: "success",
      error_reason: null,
    });
    expect(chat.conversation_id.length).toBeGreaterThan(0);
    expect(chat.run_id).not.toBeNull();
    expect(chat.message_id).not.toBeNull();
  }

  expect(title).toMatchObject({
    organization_id: userId,
    member_id: memberId,
    use_case: "title",
    provider: "openai",
    model: REAL_AGENT_TITLE_MODEL,
    model_source: "deployment",
    input_tokens: REAL_AGENT_TITLE_TOKENS.input,
    output_tokens: REAL_AGENT_TITLE_TOKENS.output,
    cached_tokens: REAL_AGENT_TITLE_TOKENS.cached,
    status: "success",
    error_reason: null,
    run_id: null,
    message_id: null,
  });
});
