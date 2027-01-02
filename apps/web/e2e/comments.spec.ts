import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { enterDemoWorkspace } from "./support";

const modifier = process.platform === "darwin" ? "Meta" : "Control";

async function openDocument(page: Page): Promise<Locator> {
  await page.goto("/workspaces/ws_demo");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  const editor = page.locator(".ProseMirror");
  await expect(editor).toBeVisible();
  return editor;
}

async function waitForBoard(page: Page): Promise<Locator> {
  const canvas = page.locator(".tl-container");
  await expect(canvas).toBeVisible({ timeout: 60_000 });
  return canvas;
}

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

async function wordPoint(page: Page, word: string): Promise<{ x: number; y: number }> {
  await page.locator(".ProseMirror").scrollIntoViewIfNeeded();
  return page.evaluate((target) => {
    const root = document.querySelector(".ProseMirror");
    if (root === null) throw new Error("the editor is missing");
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node !== null) {
      const text = node.textContent ?? "";
      const index = text.indexOf(target);
      if (index !== -1) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + target.length);
        const box = range.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      }
      node = walker.nextNode();
    }
    throw new Error(`The text ${target} is missing.`);
  }, word);
}

async function stableBox(page: Page, locator: Locator) {
  let previous: { x: number; y: number; width: number; height: number } | null = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const box = await locator.boundingBox();
    if (
      box !== null &&
      previous !== null &&
      Math.abs(box.x - previous.x) < 1 &&
      Math.abs(box.y - previous.y) < 1 &&
      Math.abs(box.width - previous.width) < 1 &&
      Math.abs(box.height - previous.height) < 1
    ) {
      return box;
    }
    previous = box;
    await page.waitForTimeout(100);
  }
  throw new Error("the element did not settle");
}

async function selectDocumentWord(page: Page, word: string): Promise<void> {
  const point = await wordPoint(page, word);
  await page.mouse.dblclick(point.x, point.y);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe(word);
}

test("a document passage comment survives reload, navigates, replies, edits, resolves, syncs live and deletes", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await enterDemoWorkspace(page);
  const editor = await openDocument(page);
  const stamp = `Slip ${Date.now()}`;

  await editor.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press("Backspace");
  await page.keyboard.type(`The onboarding checklist ships ${stamp}.`);
  await expect(editor).toContainText("onboarding checklist");

  await page.getByTestId("comments-tab").click();
  await page.getByTestId("comments-mode-toggle").click();
  await selectDocumentWord(page, "onboarding");
  await page.getByTestId("add-comment").click();

  const composer = page.getByTestId("comment-composer");
  await expect(composer).toBeVisible();
  await composer.getByRole("textbox", { name: "Comment" }).fill("Looks good");
  await composer.getByRole("button", { name: "Comment", exact: true }).click();

  const panel = page.getByTestId("comments-panel-document");
  const card = panel.getByTestId("comment-thread").filter({ hasText: "onboarding" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Looks good");
  const marker = page.locator(
    '[data-testid="comment-marker"][aria-label="Open comment: onboarding"]',
  );
  await expect(marker).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await page.getByTestId("comments-tab").click();
  await expect(page.getByTestId("comments-panel-document").getByText("Looks good")).toBeVisible();
  await expect(page.getByTestId("comment-marker").first()).toBeVisible({ timeout: 30_000 });

  await card.getByRole("button", { name: "onboarding", exact: true }).click();
  await expect(card).toHaveAttribute("data-active", "true");
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toBe("onboarding");

  await card.getByLabel("Reply to thread").fill("Ship it");
  await card.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(card).toContainText("Ship it");

  const firstComment = card.getByTestId("comment").filter({ hasText: "Looks good" });
  await firstComment.getByRole("button", { name: "Edit", exact: true }).click();
  await card.getByLabel("Edit comment").fill("Looks great");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card).toContainText("Looks great");

  await card.getByRole("button", { name: "Resolve", exact: true }).click();
  await expect(card.getByRole("button", { name: "Reopen", exact: true })).toBeVisible();
  await expect(card).toContainText("Resolved");
  await card.getByRole("button", { name: "Expand thread", exact: true }).click();
  await expect(card).toContainText("Looks great");

  const second = await context.newPage();
  await second.goto("/workspaces/ws_demo");
  await expect(
    second.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await second.getByTestId("comments-tab").click();
  const secondCard = second
    .getByTestId("comments-panel-document")
    .getByTestId("comment-thread")
    .filter({ hasText: "Looks great" });
  await expect(secondCard).toBeVisible({ timeout: 30_000 });
  await secondCard.getByRole("button", { name: "Expand thread", exact: true }).click();
  await expect(secondCard).toContainText("Looks great");

  await card.getByLabel("Reply to thread").fill("Live reply");
  await card.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(secondCard).toContainText("Live reply", { timeout: 20_000 });

  const editedComment = card.getByTestId("comment").filter({ hasText: "Looks great" });
  await editedComment.getByRole("button", { name: "Delete comment", exact: true }).click();
  await expect(card.getByTestId("comment").filter({ hasText: "Looks great" })).toHaveCount(0);

  await card.getByRole("button", { name: "Delete thread", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("deleting the anchored passage marks the thread outdated with its quote and no marker", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await enterDemoWorkspace(page);
  const editor = await openDocument(page);
  const stamp = Date.now();

  await editor.click();
  await page.keyboard.press(`${modifier}+a`);
  await page.keyboard.press("Backspace");
  await page.keyboard.type(`The retire plan ships ${stamp}.`);
  await expect(editor).toContainText("retire plan");

  await page.getByTestId("comments-tab").click();
  await page.getByTestId("comments-mode-toggle").click();
  await selectDocumentWord(page, "retire");
  await page.getByTestId("add-comment").click();
  const composer = page.getByTestId("comment-composer");
  await composer.getByRole("textbox", { name: "Comment" }).fill(`Retire note ${stamp}`);
  await composer.getByRole("button", { name: "Comment", exact: true }).click();

  const panel = page.getByTestId("comments-panel-document");
  const card = panel.getByTestId("comment-thread").filter({ hasText: `Retire note ${stamp}` });
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-outdated", "false");
  const marker = page.locator('[data-testid="comment-marker"][aria-label="Open comment: retire"]');
  await expect(marker).toBeVisible();

  await selectDocumentWord(page, "retire");
  await page.keyboard.press("Backspace");

  await expect(card).toHaveAttribute("data-outdated", "true");
  await expect(marker).toHaveCount(0);
  await expect(card).toContainText("retire");
  await card.getByLabel("Reply to thread").fill("Still readable");
  await card.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(card).toContainText("Still readable");

  await card.getByRole("button", { name: "Delete thread", exact: true }).click();
  await expect(card).toHaveCount(0);
});

test("a canvas pin on empty canvas and on a shape survives reload, and deleting the shape marks the thread outdated", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo");
  const canvas = await waitForBoard(page);
  const stamp = Date.now();
  await page.getByTestId("comments-tab").click();
  const panel = page.getByTestId("comments-panel-canvas");
  const canvasToolbar = page.locator(".tlui-main-toolbar");
  await expect(canvasToolbar.getByTestId("canvas-comments-mode-toggle")).toBeVisible();
  await expect(canvasToolbar.getByTestId("canvas-add-comment")).toBeVisible();

  await canvasToolbar.getByTestId("canvas-comments-mode-toggle").click();
  await expect(page.getByTestId("canvas-comments-overlay")).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const pointBox = await canvas.boundingBox();
  if (pointBox === null) throw new Error("the canvas has no box");
  await page.mouse.click(pointBox.x + pointBox.width * 0.82, pointBox.y + pointBox.height * 0.78);

  const composer = page.getByTestId("comment-composer");
  await expect(composer).toBeVisible();
  await composer.getByRole("textbox", { name: "Comment" }).fill(`Canvas note ${stamp}`);
  await composer.getByRole("button", { name: "Comment", exact: true }).click();

  const pointCard = panel.getByTestId("comment-thread").filter({ hasText: `Canvas note ${stamp}` });
  await expect(pointCard).toBeVisible();
  const pointThreadId = await pointCard.getAttribute("data-thread-id");
  if (pointThreadId === null) throw new Error("the point thread has no id");
  const pointPin = page.locator(`[data-testid="comment-pin"][data-thread-id="${pointThreadId}"]`);
  await expect(pointPin).toBeVisible();

  await page.reload();
  await waitForBoard(page);
  await page.getByTestId("comments-tab").click();
  await expect(
    page.getByTestId("comments-panel-canvas").getByText(`Canvas note ${stamp}`),
  ).toBeVisible();
  await expect(
    page.locator(`[data-testid="comment-pin"][data-thread-id="${pointThreadId}"]`),
  ).toBeVisible({ timeout: 30_000 });

  const before = new Set(await shapeIds(page));
  await page.getByRole("button", { name: "Rectangle — R" }).click();
  await canvas.scrollIntoViewIfNeeded();
  const drawBox = await canvas.boundingBox();
  if (drawBox === null) throw new Error("the canvas has no box");
  const start = { x: drawBox.x + drawBox.width * 0.62, y: drawBox.y + drawBox.height * 0.3 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 160, start.y + 100, { steps: 12 });
  await page.mouse.up();
  let drawnShapeId = "";
  await expect
    .poll(
      async () => {
        const added = (await shapeIds(page)).filter((id) => !before.has(id));
        drawnShapeId = added[0] ?? "";
        return added.length;
      },
      { timeout: 20_000 },
    )
    .toBe(1);

  await page.getByTestId("canvas-comments-mode-toggle").click();
  await expect(page.getByTestId("canvas-comments-overlay")).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  const shapeBox = await canvas.boundingBox();
  if (shapeBox === null) throw new Error("the canvas has no box");
  const shapePoint = {
    x: shapeBox.x + shapeBox.width * 0.62 + 80,
    y: shapeBox.y + shapeBox.height * 0.3 + 50,
  };
  await page.mouse.click(shapePoint.x, shapePoint.y);
  await expect(composer).toBeVisible();
  await composer.getByRole("textbox", { name: "Comment" }).fill(`Shape note ${stamp}`);
  await composer.getByRole("button", { name: "Comment", exact: true }).click();

  const shapeCard = panel.getByTestId("comment-thread").filter({ hasText: `Shape note ${stamp}` });
  await expect(shapeCard).toBeVisible();
  const shapeThreadId = await shapeCard.getAttribute("data-thread-id");
  if (shapeThreadId === null) throw new Error("the shape thread has no id");
  const shapePin = page.locator(`[data-testid="comment-pin"][data-thread-id="${shapeThreadId}"]`);
  await expect(shapePin).toBeVisible();

  await page.reload();
  await waitForBoard(page);
  await page.getByTestId("comments-tab").click();
  await expect(
    page.locator(`[data-testid="comment-pin"][data-thread-id="${shapeThreadId}"]`),
  ).toBeVisible({ timeout: 30_000 });

  await canvas.scrollIntoViewIfNeeded();
  await expect(page.getByText("Loading comments…")).toHaveCount(0, { timeout: 30_000 });
  const drawnShape = page.locator(`.tl-shape[data-shape-id="${drawnShapeId}"]`);
  await expect(drawnShape).toBeVisible({ timeout: 30_000 });
  const deleteBox = await stableBox(page, drawnShape);
  await page.mouse.click(deleteBox.x + deleteBox.width / 2, deleteBox.y + 3);
  await expect(page.getByRole("button", { name: /^Delete —/ })).toBeEnabled({ timeout: 10_000 });
  await page.keyboard.press("Delete");
  const reloadedShapeCard = page
    .getByTestId("comments-panel-canvas")
    .getByTestId("comment-thread")
    .filter({ hasText: `Shape note ${stamp}` });
  await expect(reloadedShapeCard).toHaveAttribute("data-outdated", "true");
  await expect(reloadedShapeCard).toContainText("shape");
  await expect(
    page.locator(`[data-testid="comment-pin"][data-thread-id="${shapeThreadId}"]`),
  ).toHaveCount(0);
  await expect(
    page.locator(`[data-testid="comment-pin"][data-thread-id="${pointThreadId}"]`),
  ).toBeVisible();

  await pointCard.getByRole("button", { name: "Delete thread", exact: true }).click();
  await expect(pointCard).toHaveCount(0);
  await reloadedShapeCard.getByRole("button", { name: "Delete thread", exact: true }).click();
  await expect(reloadedShapeCard).toHaveCount(0);
});
