import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { enterDemoWorkspace, signUp, toast } from "./support";

const WIDE = { width: 1280, height: 900 };
const NARROW = { width: 390, height: 844 };

function agentPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Agent" });
}

async function keepScreenshot(page: Page, name: string): Promise<void> {
  await test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
}

async function foldAndRestore(page: Page): Promise<void> {
  const panel = agentPanel(page);
  const composer = panel.getByLabel("Message the agent");

  await expect(panel).toBeVisible();
  await expect(composer).toBeVisible();

  const draft = `a draft the fold keeps ${Date.now()}`;
  await composer.fill(draft);

  await panel.getByRole("button", { name: "Collapse agent panel" }).click();
  await expect(panel.getByRole("button", { name: "Expand agent panel" })).toBeVisible();
  await expect(composer).toBeHidden();

  await panel.getByRole("button", { name: "Expand agent panel" }).click();
  await expect(composer).toBeVisible();
  await expect(composer).toHaveValue(draft);

  await composer.fill("");
}

async function expectPanelOnTheRight(page: Page, pageHeading: Locator): Promise<void> {
  const panel = agentPanel(page);

  await expect(panel).toBeVisible();
  await expect(pageHeading).toBeVisible();

  const panelBox = await panel.boundingBox();
  const headingBox = await pageHeading.boundingBox();
  if (panelBox === null || headingBox === null) throw new Error("the surface has no boxes");

  expect(panelBox.width).toBeGreaterThanOrEqual(320);
  expect(panelBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
  expect(panelBox.y).toBeLessThan(headingBox.y + 50);
}

test("the workspaces index carries the agent panel on the right, and it folds", async ({
  page,
}) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces");
  await page.setViewportSize(WIDE);

  await expectPanelOnTheRight(page, page.getByRole("heading", { name: "Workspaces", exact: true }));
  await foldAndRestore(page);
  await keepScreenshot(page, "workspaces-wide");
});

test("the archive carries the same agent panel on the right", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/archive");
  await page.setViewportSize(WIDE);

  await expectPanelOnTheRight(page, page.getByRole("heading", { name: "Archived workspaces" }));
  await foldAndRestore(page);
  await keepScreenshot(page, "archive-wide");
});

test("a workspace page keeps the agent panel on the right, acting on that workspace", async ({
  page,
}) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo");
  await page.setViewportSize(WIDE);

  await expectPanelOnTheRight(page, page.getByRole("heading", { name: "Demo workspace" }));
  await expect(page.getByText("Document service unavailable")).toHaveCount(0);

  const panel = agentPanel(page);
  await expect(panel.getByTestId("chat-context")).toHaveText(
    "The agent will act on “Demo workspace”.",
  );

  const title = await page.getByRole("heading", { name: "Demo workspace" }).boundingBox();
  const menu = await page.getByRole("button", { name: "Workspace actions" }).boundingBox();
  if (title === null || menu === null) throw new Error("the header has no boxes");

  expect(title.height).toBeLessThan(80);
  expect(menu.y).toBeLessThan(title.y + title.height);
  expect(menu.y + menu.height).toBeGreaterThan(title.y);
  expect(menu.x).toBeGreaterThan(title.x + title.width);

  await foldAndRestore(page);
  await keepScreenshot(page, "workspace-wide");
});

test("a workspace page scrolls its content without moving the agent panel", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo");
  await page.setViewportSize({ width: 1280, height: 480 });

  const panel = agentPanel(page);
  const content = page.getByTestId("page-content");

  await expect(panel).toBeVisible();
  await expect(page.getByRole("heading", { name: "Demo workspace" })).toBeVisible();

  const before = await panel.boundingBox();
  const room = await content.evaluate((element) => ({
    client: element.clientHeight,
    scroll: element.scrollHeight,
  }));
  expect(room.scroll).toBeGreaterThan(room.client);

  const scrolled = await content.evaluate((element) => {
    element.scrollTo(0, 400);
    return element.scrollTop;
  });
  const mainScroll = await page.locator("#main").evaluate((element) => element.scrollTop);
  const after = await panel.boundingBox();

  expect(scrolled).toBeGreaterThan(0);
  expect(mainScroll).toBe(0);
  if (before === null || after === null) throw new Error("the panel has no boxes");
  expect(after.y).toBe(before.y);
  expect(after.height).toBe(before.height);
});

test("the agent panel moves below the page on a narrow window", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces");
  await page.setViewportSize(NARROW);

  const panel = agentPanel(page);
  const heading = page.getByRole("heading", { name: "Workspaces", exact: true });
  await expect(panel).toBeVisible();

  const panelBox = await panel.boundingBox();
  const headingBox = await heading.boundingBox();
  if (panelBox === null || headingBox === null) throw new Error("the surface has no boxes");

  expect(panelBox.y).toBeGreaterThan(headingBox.y + 100);
  expect(panelBox.width).toBeLessThanOrEqual(NARROW.width);
  expect(Math.round(panelBox.width)).toBe(NARROW.width);

  await page.getByRole("button", { name: "Collapse agent panel" }).click();
  await expect(page.getByRole("button", { name: "Expand agent panel" })).toBeVisible();
  await keepScreenshot(page, "workspaces-narrow");
});

test("the dashboard keeps the chat on the page, in a wider column than v1's narrow one", async ({
  page,
}) => {
  await signUp(page);
  await page.setViewportSize(WIDE);

  await expect(page.getByRole("heading", { name: "What are we planning today?" })).toBeVisible();
  await expect(agentPanel(page)).toHaveCount(0);

  const chat = page.locator("#main").getByTestId("chat-panel");
  await expect(chat).toBeVisible();

  const chatBox = await chat.boundingBox();
  const latest = await page.getByRole("heading", { name: /^Latest in / }).boundingBox();
  if (chatBox === null || latest === null) throw new Error("the dashboard has no boxes");

  expect(chatBox.width).toBeGreaterThan(800);
  expect(chatBox.y).toBeLessThan(latest.y);

  await keepScreenshot(page, "dashboard-wide");
});

async function createWorkspaceFrom(
  page: Page,
  destination: string,
  trigger: Locator,
  name: string,
  description: string,
): Promise<void> {
  await page.goto(destination);
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "Create a new workspace" });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Workspace name").fill(name);
  await dialog.getByLabel("Description", { exact: false }).fill(description);
  await keepScreenshot(page, `create-dialog-${name.replaceAll(" ", "-")}`);

  await dialog.getByRole("button", { name: "Create workspace" }).click();

  await page.waitForURL((url) => url.pathname.startsWith("/workspaces/"));
  await expect(toast(page, `Created workspace “${name}”.`)).toBeVisible();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByText("Untitled workspace")).toHaveCount(0);

  await page.goto("/workspaces");
  const card = page.locator("#main").getByRole("heading", { name, exact: true });
  await expect(card).toBeVisible();
  await expect(page.locator("#main").getByText(description)).toBeVisible();
  await expect(page.getByText("Untitled workspace")).toHaveCount(0);
}

test("the dashboard button creates a named workspace with a description", async ({ page }) => {
  await signUp(page);

  await createWorkspaceFrom(
    page,
    "/dashboard",
    page.getByRole("button", { name: "New workspace", exact: true }),
    "Dashboard plan",
    "Started from the dashboard button.",
  );
});

test("the sidebar entry creates a named workspace with a description", async ({ page }) => {
  await signUp(page);

  await createWorkspaceFrom(
    page,
    "/dashboard",
    page.getByRole("button", { name: "Create new workspace" }),
    "Sidebar plan",
    "Started from the sidebar.",
  );
});

test("the index header button creates a named workspace with a description", async ({ page }) => {
  await signUp(page);

  await createWorkspaceFrom(
    page,
    "/workspaces",
    page.getByRole("button", { name: "New workspace", exact: true }),
    "Index plan",
    "Started from the index header.",
  );
});

test("the empty index button creates a named workspace with a description", async ({ page }) => {
  await signUp(page);

  await createWorkspaceFrom(
    page,
    "/workspaces",
    page.getByRole("button", { name: "Create your first workspace" }),
    "First plan",
    "Started from the empty index.",
  );
});

test("the create dialog cancels without making a workspace", async ({ page }) => {
  await signUp(page);
  await page.goto("/workspaces");

  await page.getByRole("button", { name: "New workspace", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a new workspace" });
  await dialog.getByLabel("Workspace name").fill("Never created");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "No workspaces yet" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Never created" })).toHaveCount(0);
});
