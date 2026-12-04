import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { enterDemoWorkspace } from "./support";

/**
 * The canvas path end to end: the real canvas room service, the real tldraw
 * board in the browser, and a scripted agent turn (the stub answers where the
 * model would). What the model does is covered by the agent's unit suite; what
 * this suite proves is that an action reaches the open board, that it is
 * undoable, and that a room with no board draws the action itself.
 */

const DEMO_WORKSPACE = "ws_demo";
const canvasUrl = process.env.CANVAS_SERVICE_INTERNAL_URL ?? "http://127.0.0.1:3104";
const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";

type ShapeRecord = { id?: string; meta?: Record<string, unknown> };

/** The room's snapshot carries its own content, not tldraw's store map. */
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

/** Shapes the agent wrote, whichever ids the room gave them. */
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
        accountId: "acct_demo",
        requestedByUserId: "user-e2e",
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

  // tldraw fills its own container; the canvas service must also have opened a
  // socket before the room will choose the browser as the applier.
  await expect(page.locator(".tl-container")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => boardsIn(DEMO_WORKSPACE), { timeout: 30_000 }).toBeGreaterThan(0);

  const before = (await agentShapes(DEMO_WORKSPACE)).length;
  const beforeRevision = await revisionOf(DEMO_WORKSPACE);

  // The panel reads the thread on mount; that settles the hydration too, so a
  // typed message is controlled state rather than a value React overwrites.
  await expect(page.getByText("Nothing asked yet")).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Message the agent").fill("Add a card to the canvas.");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();

  // The stub streams a canvas.create result in client mode; the panel hands the
  // records to the board, which puts them in its own editor transaction.
  await expect
    .poll(async () => (await agentShapes(DEMO_WORKSPACE)).length, { timeout: 45_000 })
    .toBe(before + 1);

  // The board acks the action under the id the room recorded — the run-scoped
  // replay key, not the provider's tool call id. An ack that names the wrong
  // id is refused, and the room's revision would stay where it was while the
  // shape still appeared through sync.
  await expect.poll(() => revisionOf(DEMO_WORKSPACE), { timeout: 15_000 }).toBe(beforeRevision + 1);

  // The board applied it inside its own history, so the person can undo it.
  await page.locator(".tl-container").click({ position: { x: 320, y: 240 } });
  await page.keyboard.press("Control+z");

  await expect
    .poll(async () => (await agentShapes(DEMO_WORKSPACE)).length, { timeout: 15_000 })
    .toBe(before);
});

test("a room with no board draws the action, and the board loads it", async ({ page }) => {
  test.setTimeout(120_000);

  await enterDemoWorkspace(page);

  // No workspace page has been opened, so presence is zero and the room itself
  // must write the records.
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

  // The board's sync client loads the room's snapshot, so the headless record is
  // the one the person sees and can undo.
  expect((await shapesOf(DEMO_WORKSPACE)).map((shape) => shape.id)).toContain(shapeId);
});
