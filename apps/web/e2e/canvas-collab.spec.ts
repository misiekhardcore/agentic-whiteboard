import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { enterDemoWorkspace } from "./support";

const DEMO_WORKSPACE = "ws_demo";

async function shapeIds(page: Page): Promise<string[]> {
  return page.locator(".tl-shape").evaluateAll((elements) => {
    const ids = new Set<string>();
    for (const element of elements) {
      const id = element.getAttribute("data-shape-id");
      if (id !== null) ids.add(id);
    }
    return [...ids];
  });
}

async function waitForBoard(page: Page): Promise<void> {
  await expect(page.locator(".tl-container")).toBeVisible({ timeout: 60_000 });
}

async function drawRectangle(page: Page): Promise<void> {
  const canvas = page.locator(".tl-container");

  await page.bringToFront();
  await page.getByRole("button", { name: "Rectangle — R" }).click();
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (box === null) throw new Error("the canvas has no box");

  const start = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.35 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 160, start.y + 100, { steps: 12 });
  await page.mouse.up();
}

test("a shape drawn in one session arrives in the other without a reload and survives a reload", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);

  await enterDemoWorkspace(page);
  await page.goto(`/workspaces/${DEMO_WORKSPACE}`);
  await waitForBoard(page);

  const second = await context.newPage();
  await second.goto(`/workspaces/${DEMO_WORKSPACE}`);
  await waitForBoard(second);

  const before = new Set(await shapeIds(page));
  await drawRectangle(page);

  let drawnId = "";
  await expect
    .poll(
      async () => {
        const added = (await shapeIds(page)).filter((id) => !before.has(id));
        drawnId = added[0] ?? "";
        return added.length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);
  expect(drawnId.length).toBeGreaterThan(0);

  const selector = `.tl-shape[data-shape-id="${drawnId}"]`;
  await expect(second.locator(selector)).toBeVisible({ timeout: 20_000 });

  await second.reload();
  await waitForBoard(second);
  await expect(second.locator(selector)).toBeVisible({ timeout: 30_000 });
});
