import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { enterDemoWorkspace, queryDb, signUp } from "./support";

type SinkMessage = {
  topic: string;
  event: string;
  private?: boolean;
  payload?: { keys?: string[]; at?: string };
};

const sinkUrl = process.env.REALTIME_BROADCAST_URL ?? "http://127.0.0.1:3300";

/**
 * The sink is started by the Playwright web server. A run that points at
 * somebody else's app has no sink, and this suite asserts the publication
 * rather than the delivery, so it is the realtime suite that covers that run.
 */
test.beforeEach(() => {
  test.skip(process.env.E2E_SKIP_WEB_SERVER === "1", "the sink is started by the web server");
});

async function clearSink(): Promise<void> {
  const response = await fetch(`${sinkUrl}/messages`, { method: "DELETE" });
  if (!response.ok) throw new Error(`clearing the sink failed with ${response.status}`);
}

async function readSink(): Promise<SinkMessage[]> {
  const response = await fetch(`${sinkUrl}/messages`);
  if (!response.ok) throw new Error(`reading the sink failed with ${response.status}`);

  const body = (await response.json()) as { messages?: SinkMessage[] };
  return body.messages ?? [];
}

/** The broadcast is scheduled after the response, so the first read may win. */
async function waitForMessage(
  predicate: (message: SinkMessage) => boolean,
  description: string,
): Promise<SinkMessage> {
  const deadline = Date.now() + 15_000;

  while (Date.now() < deadline) {
    const match = (await readSink()).find(predicate);
    if (match !== undefined) return match;

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error(
    `timed out waiting for ${description}; the sink holds ${JSON.stringify(await readSink())}`,
  );
}

test("creating a workspace publishes the workspaces key to the person's topic", async ({
  page,
}) => {
  const person = await signUp(page);
  const rows = await queryDb<{ id: string }>(`select id from "user" where email = $1`, [
    person.email,
  ]);
  const userId = rows[0]?.id;
  if (userId === undefined) throw new Error("the person's row was not written.");

  await page.goto("/workspaces");
  await clearSink();

  await page.getByRole("button", { name: "Create your first workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  const message = await waitForMessage(
    (candidate) =>
      candidate.topic === `app:user:${userId}` &&
      candidate.payload?.keys?.includes("workspaces") === true,
    "the workspaces publication on the person's topic",
  );

  expect(message.event).toBe("changes");
  // A message without the flag reaches no private channel, silently.
  expect(message.private).toBe(true);
  expect(message.payload?.at).toEqual(expect.any(String));
});

test("an account write publishes the organization key to the account topic", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/dashboard/organization");

  const invitee = `publication-${randomUUID()}@example.com`;
  await page.getByLabel("Email").fill(invitee);

  await clearSink();
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(`Invitation sent to ${invitee}.`)).toBeVisible();

  const message = await waitForMessage(
    (candidate) =>
      candidate.topic === "app:org:acct_demo" &&
      candidate.payload?.keys?.includes("organization") === true,
    "the organization publication on the account topic",
  );

  expect(message.private).toBe(true);
});

test("reading a page publishes nothing", async ({ page }) => {
  await enterDemoWorkspace(page);

  // Let anything the sign-up and account switch scheduled drain first.
  await page.goto("/workspaces");
  await page.waitForTimeout(300);
  await clearSink();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
  await page.waitForTimeout(1_500);

  // A page render reads through a capability; a read declares no change.
  expect(await readSink()).toEqual([]);
});
