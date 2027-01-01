import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { queryDb, signUp, upgradePersonalToPro } from "./support";

const HELP_PASSAGE =
  "Every workspace starts with an empty document and an empty canvas, and both surfaces are ready immediately.";
const HELP_URL = "/help/getting-started#create-a-workspace";
const ARCHIVE_DESCRIPTION = "Archive a workspace; its document becomes read-only.";

type AgentPart = { type?: unknown; toolName?: unknown; state?: unknown; errorText?: unknown };
type AgentThreadBody = { messages: { parts: AgentPart[] }[] };

function helpEmbedding(): string {
  return JSON.stringify([1, ...Array.from({ length: 767 }, () => 0)]);
}

async function seedHelpPassage(): Promise<void> {
  await queryDb(
    `insert into help_chunk (id, content, embedding, embedding_model, title, heading, anchor, url)
     values ($1, $2, $3::vector, $4, $5, $6, $7, $8)
     on conflict (id) do update set
       content = excluded.content,
       embedding = excluded.embedding,
       embedding_model = excluded.embedding_model,
       title = excluded.title,
       heading = excluded.heading,
       anchor = excluded.anchor,
       url = excluded.url`,
    [
      randomUUID(),
      HELP_PASSAGE,
      helpEmbedding(),
      "e2e-embedding-model",
      "Getting started",
      "Create a workspace",
      "create-a-workspace",
      HELP_URL,
    ],
  );
}

async function createWorkspace(page: Page, name: string): Promise<string> {
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "Create your first workspace" }).click();
  await page.getByLabel("Workspace name").fill(name);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  const id = new URL(page.url()).pathname.split("/").at(-1);
  if (id === undefined || id.length === 0) throw new Error("the workspace URL has no id");
  return id;
}

async function sendPrompt(page: Page, text: string): Promise<void> {
  await expect(page.getByTestId("chat-panel")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message the agent").fill(text);
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();
}

async function archivedAt(workspaceId: string): Promise<string | null> {
  const rows = await queryDb<{ archivedAt: string | null }>(
    `select archived_at as "archivedAt" from workspace where id = $1`,
    [workspaceId],
  );
  return rows[0]?.archivedAt ?? null;
}

async function archiveActivities(workspaceId: string): Promise<Record<string, unknown>[]> {
  return queryDb<Record<string, unknown>>(
    `select actor_type, approved_by_user_id, run_id
       from workspace_activity
      where workspace_id = $1 and kind = 'ARCHIVED'`,
    [workspaceId],
  );
}

async function waitForApprovalCard(page: Page): Promise<void> {
  const panel = page.getByTestId("chat-panel");
  await expect(panel).toContainText(ARCHIVE_DESCRIPTION, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reject" })).toBeVisible();
}

test("a signed-in person opens the help pages and the agent's help search cites one", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await signUp(page, "Helen Help");
  await seedHelpPassage();

  await page.goto("/help");
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();

  await page.getByRole("link", { name: /Getting started/ }).click();
  await page.waitForURL(/\/help\/getting-started$/);
  await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(page.getByText(HELP_PASSAGE)).toBeVisible();

  await page.goto("/dashboard");
  await sendPrompt(page, "Search the help pages: how do I create a workspace?");

  const panel = page.getByTestId("chat-panel");
  await expect(panel).toContainText("From: Getting started", { timeout: 120_000 });
  await expect(panel).toContainText(HELP_PASSAGE);

  const [cited] = await Promise.all([
    page.waitForEvent("popup"),
    panel.getByRole("link", { name: "Getting started" }).click(),
  ]);
  await cited.waitForURL(new RegExp(`${HELP_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(cited.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(cited.getByText(HELP_PASSAGE)).toBeVisible();
});

test("an agent asked to share answers with the Share steps and mints no link", async ({ page }) => {
  test.setTimeout(180_000);

  const person = await signUp(page, "Sam Sharer");
  const workspaceId = await createWorkspace(page, "Agent share");
  await upgradePersonalToPro(page, person.email);
  await sendPrompt(page, "Share this with the client.");

  const panel = page.getByTestId("chat-panel");
  await expect(panel).toContainText("A share link grants read-only access", {
    timeout: 120_000,
  });
  await expect(panel).toContainText("Press Share beside Rename");
  await expect(panel.getByRole("link", { name: "Workspaces" }).first()).toHaveAttribute(
    "href",
    "/workspaces",
  );
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(0);
  expect(
    await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
      workspaceId,
    ]),
  ).toEqual([]);
});

test("a gated agent call parks, shows the capability description, and approval runs it once", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await signUp(page, "Ada Approver");
  const workspaceId = await createWorkspace(page, "Approval archive");
  await expect(page.getByTestId("chat-panel")).toBeVisible({ timeout: 30_000 });
  await sendPrompt(page, "Archive this workspace.");

  await waitForApprovalCard(page);
  expect(await archivedAt(workspaceId)).toBeNull();
  expect(await archiveActivities(workspaceId)).toEqual([]);

  const runs = await queryDb<{ status: string }>(
    `select status from agent_run where workspace_id = $1 order by created_at desc limit 1`,
    [workspaceId],
  );
  expect(runs[0]?.status).toBe("awaiting_approval");

  await page.getByRole("button", { name: "Approve" }).click();

  await expect(page.getByTestId("chat-panel")).toContainText("Archived.", { timeout: 60_000 });
  await expect.poll(async () => archivedAt(workspaceId), { timeout: 30_000 }).not.toBeNull();
  expect(await archiveActivities(workspaceId)).toEqual([
    expect.objectContaining({
      actor_type: "AGENT",
      approved_by_user_id: expect.any(String),
      run_id: expect.any(String),
    }),
  ]);
});

test("a gated agent call parks, and rejection records the decision without running it", async ({
  page,
}) => {
  test.setTimeout(180_000);

  await signUp(page, "Rita Rejecter");
  const workspaceId = await createWorkspace(page, "Approval reject");
  await expect(page.getByTestId("chat-panel")).toBeVisible({ timeout: 30_000 });

  const createdThread = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/agent/threads") &&
      response.request().method() === "POST" &&
      response.ok(),
  );
  await sendPrompt(page, "Archive this workspace.");
  const threadId = ((await (await createdThread).json()) as { thread: { id: string } }).thread.id;

  await waitForApprovalCard(page);
  await page.getByRole("button", { name: "Reject" }).click();

  const panel = page.getByTestId("chat-panel");
  await expect(panel).toContainText("I did not archive it.", { timeout: 60_000 });
  expect(await archivedAt(workspaceId)).toBeNull();
  expect(await archiveActivities(workspaceId)).toEqual([]);

  const threadResponse = await page.request.get(
    `/api/agent/thread?threadId=${encodeURIComponent(threadId)}`,
  );
  expect(threadResponse.ok()).toBe(true);
  const thread = (await threadResponse.json()) as AgentThreadBody;
  const archive = thread.messages
    .flatMap((message) => message.parts)
    .find((part) => part.toolName === "workspace_archive");
  expect(archive).toMatchObject({
    state: "output-error",
    errorText: expect.stringContaining(
      `The person did not approve: ${ARCHIVE_DESCRIPTION} Nothing was changed.`,
    ),
  });

  await page.reload();
  await expect(page.getByTestId("chat-panel")).toContainText("I did not archive it.", {
    timeout: 30_000,
  });
  expect(await archivedAt(workspaceId)).toBeNull();
});
