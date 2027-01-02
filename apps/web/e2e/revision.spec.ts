import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { enterDemoWorkspace, toast } from "./support";

function editor(page: Page) {
  return page.locator(".ProseMirror");
}

function revisionBadge(page: Page) {
  return page.getByTestId("doc-revision");
}

function numberOf(text: string, pattern: RegExp): number | null {
  const match = pattern.exec(text);
  return match === null ? null : Number(match[1]);
}

test("typing bumps the revision live and Ctrl+S saves it", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });

  const body = editor(page);
  await expect(body).toBeVisible();

  await expect(revisionBadge(page)).toContainText(/revision\s+\d+/);
  const initial = numberOf(await revisionBadge(page).innerText(), /revision\s+(\d+)/);
  if (initial === null) throw new Error("The revision badge showed no number.");

  await body.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("A revision bump");

  await expect
    .poll(async () => numberOf(await revisionBadge(page).innerText(), /revision\s+(\d+)/) ?? -1, {
      timeout: 15_000,
    })
    .toBeGreaterThan(initial);

  await expect(toast(page, /Saved Demo workspace/)).toHaveCount(0);

  await page.keyboard.press("Control+s");
  const saved = page.getByRole("status").filter({ hasText: "Saved · rev-" });
  await expect(saved).toBeVisible();

  const savedRevision = numberOf(await saved.innerText(), /rev-(\d+)/);
  if (savedRevision === null) throw new Error("The save reported no revision.");

  await expect(revisionBadge(page)).toContainText(`revision ${savedRevision}`);
  await expect(toast(page, `Saved Demo workspace · rev-${savedRevision}.`)).toBeVisible();

  const centers = await page.locator(".doc-bar-status > *").evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2;
    }),
  );
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(4);

  const sideBox = await page.locator(".doc-bar-status").boundingBox();
  const toolbarBox = await page.getByRole("toolbar", { name: "Formatting" }).boundingBox();
  if (sideBox === null || toolbarBox === null) {
    throw new Error("The document bar has no status line or toolbar.");
  }
  expect(sideBox.y + sideBox.height).toBeLessThanOrEqual(toolbarBox.y);
});

test("a reload keeps the revision and the blocks it shows", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await expect(editor(page)).toBeVisible();

  const before = await revisionBadge(page).innerText();
  const blocks = await editor(page).locator(":scope > *").count();

  await page.reload();
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await expect(editor(page)).toBeVisible();

  await expect(revisionBadge(page)).toHaveText(before);
  expect(await editor(page).locator(":scope > *").count()).toBe(blocks);
});
