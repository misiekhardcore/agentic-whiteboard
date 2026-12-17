import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { enterDemoWorkspace } from "./support";

const DEMO_WORKSPACE = "ws_demo";
const canvasUrl = process.env.CANVAS_SERVICE_INTERNAL_URL ?? "http://127.0.0.1:3104";
const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";

type ShapeRecord = { id?: string; meta?: Record<string, unknown> };

type Snapshot = {
  revision: string;
  content?: { shapes?: ShapeRecord[]; bindings?: unknown[] };
};

function canvasHeaders(): Record<string, string> {
  return { authorization: `Bearer ${canvasSecret}`, "content-type": "application/json" };
}

async function boardsIn(room: string): Promise<number> {
  const response = await fetch(`${canvasUrl}/presence/${encodeURIComponent(room)}`, {
    headers: canvasHeaders(),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`presence failed with ${response.status}`);

  const body = (await response.json()) as { boards?: number };
  return body.boards ?? 0;
}

async function revisionOf(room: string): Promise<number> {
  const response = await fetch(`${canvasUrl}/snapshot/${encodeURIComponent(room)}`, {
    headers: canvasHeaders(),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`snapshot failed with ${response.status}`);

  const body = (await response.json()) as Snapshot;
  return Number(body.revision);
}

async function shapesOf(room: string): Promise<ShapeRecord[]> {
  const response = await fetch(`${canvasUrl}/snapshot/${encodeURIComponent(room)}`, {
    headers: canvasHeaders(),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`snapshot failed with ${response.status}`);

  const body = (await response.json()) as Snapshot;
  return body.content?.shapes ?? [];
}

async function agentShapes(room: string): Promise<ShapeRecord[]> {
  return (await shapesOf(room)).filter((shape) => typeof shape.meta?.canvasWrittenBy === "string");
}

async function apply(
  room: string,
  ops: { kind: string; payload: unknown }[],
  key: string,
): Promise<{ mode: "server" | "client" }> {
  const response = await fetch(`${canvasUrl}/apply/${encodeURIComponent(room)}`, {
    method: "POST",
    headers: canvasHeaders(),
    body: JSON.stringify({
      actor: {
        type: "agent",
        runId: `run-${key}`,
        organizationId: "org_demo",
        requestedByUserId: "user-e2e",
        memberId: "member-e2e",
      },
      idempotencyKey: key,
      ops,
      mode: "auto",
    }),
  });

  if (!response.ok)
    throw new Error(`apply failed with ${response.status}: ${await response.text()}`);
  return (await response.json()) as { mode: "server" | "client" };
}

test("the open board applies an agent action and undo takes it away", async ({ page }) => {
  test.setTimeout(120_000);

  await enterDemoWorkspace(page);
  await page.goto(`/workspaces/${DEMO_WORKSPACE}`);

  await expect(page.locator(".tl-container")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => boardsIn(DEMO_WORKSPACE), { timeout: 30_000 }).toBeGreaterThan(0);

  const before = (await agentShapes(DEMO_WORKSPACE)).length;
  const beforeRevision = await revisionOf(DEMO_WORKSPACE);

  await expect(page.getByTestId("chat-empty")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message the agent").fill("Add a card to the canvas.");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();

  await expect
    .poll(async () => (await agentShapes(DEMO_WORKSPACE)).length, { timeout: 45_000 })
    .toBe(before + 1);

  await expect.poll(() => revisionOf(DEMO_WORKSPACE), { timeout: 15_000 }).toBe(beforeRevision + 1);

  await page.locator(".tl-container").click({ position: { x: 320, y: 240 } });
  await page.keyboard.press("Control+z");

  await expect
    .poll(async () => (await agentShapes(DEMO_WORKSPACE)).length, { timeout: 15_000 })
    .toBe(before);
});

test("a room with no board draws the action, and the board loads it", async ({ page }) => {
  test.setTimeout(120_000);

  await enterDemoWorkspace(page);

  const shapeId = `shape:e2e-${randomUUID().slice(0, 8)}`;
  const key = `e2e-${randomUUID()}`;

  const result = await apply(
    DEMO_WORKSPACE,
    [
      {
        kind: "create",
        payload: {
          shapes: [
            { type: "geo", id: shapeId, x: 12, y: 12, w: 180, h: 90, text: "Drawn headless" },
          ],
        },
      },
    ],
    key,
  );

  expect(result.mode).toBe("server");
  expect((await shapesOf(DEMO_WORKSPACE)).map((shape) => shape.id)).toContain(shapeId);

  await page.goto(`/workspaces/${DEMO_WORKSPACE}`);
  await expect(page.locator(".tl-container")).toBeVisible({ timeout: 60_000 });

  expect((await shapesOf(DEMO_WORKSPACE)).map((shape) => shape.id)).toContain(shapeId);
});
