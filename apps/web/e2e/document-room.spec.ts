import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  enterDemoWorkspace,
  joinDemoOrganization,
  setActiveDemoOrganization,
  signUp,
  toast,
} from "./support";

const modifier = process.platform === "darwin" ? "Meta" : "Control";

async function openDocument(page: Page, workspaceId: string) {
  await page.goto(`/workspaces/${workspaceId}`);
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });

  const editor = page.locator(".ProseMirror");
  await expect(editor).toBeVisible();
  return editor;
}

test("two tabs edit the same document and a reload restores it", async ({ context }) => {
  const first = await context.newPage();
  const person = await signUp(first);
  await joinDemoOrganization(person.email);
  await setActiveDemoOrganization(first);

  const editor = await openDocument(first, "ws_demo");
  await expect(editor).toHaveAttribute("contenteditable", "true");

  await editor.click();
  await first.keyboard.press(`${modifier}+a`);
  await first.keyboard.press("Backspace");

  const stamp = `E2E ${Date.now()}`;
  await first.keyboard.type(stamp);
  await expect(editor).toContainText(stamp);

  const second = await context.newPage();
  const secondEditor = await openDocument(second, "ws_demo");
  await expect(secondEditor).toContainText(stamp);

  await secondEditor.click();
  await second.keyboard.press(`${modifier}+End`);
  await second.keyboard.type(" plus a second tab");
  await expect(editor).toContainText("plus a second tab");

  await first.reload();
  await expect(
    first.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await expect(first.locator(".ProseMirror")).toContainText("plus a second tab");
});

test("an archived workspace is read-only in the editor and toolbar", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces/ws_demo_archived");

  await expect(
    page.getByRole("alert").filter({ hasText: "This workspace is archived" }),
  ).toContainText("This workspace is archived");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Read-only — this workspace is archived");

  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toHaveAttribute("aria-disabled", "true");
  for (const name of ["Bold", "Italic", "Strike", "Heading", "Bullets", "Numbers", "Quote"]) {
    await expect(toolbar.getByRole("button", { name })).toBeDisabled();
  }

  await expect(page.getByTestId("comments-mode-toggle")).toBeDisabled();

  const editor = page.locator(".ProseMirror");
  await expect(editor).toHaveAttribute("contenteditable", "false");

  const before = await editor.innerText();
  await editor.click({ force: true });
  await page.keyboard.type("not allowed");
  await expect(editor).toHaveText(before);
});

test("a failed token request leaves the rest of the workspace usable", async ({ page }) => {
  await enterDemoWorkspace(page);
  await page.route("**/api/doc/**/token", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "document service unavailable" }),
    }),
  );

  await page.goto("/workspaces/ws_demo");

  await expect(page.getByRole("heading", { name: "Demo workspace" })).toBeVisible();
  await expect(page.getByTestId("doc-notice")).toContainText("The document is unavailable");
  await expect(page.getByRole("region", { name: "Canvas" })).toBeVisible();
  await expect(page.locator(".tl-container")).toBeVisible({ timeout: 30_000 });
});

test("a refused save shows one error toast until dismissed and no bar message", async ({
  page,
}) => {
  await enterDemoWorkspace(page);
  await page.route("**/api/doc/**/save", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ code: "forbidden", error: "The save was refused." }),
    }),
  );

  await page.goto("/workspaces/ws_demo");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  await expect(page.locator(".ProseMirror")).toBeVisible();

  await page.keyboard.press("Control+s");

  await expect(toast(page, "The save of Demo workspace was refused.")).toBeVisible();
  await expect(page.locator(".doc-bar-status")).not.toContainText("The save was refused.");
  await expect(page.locator(".doc-bar-status")).not.toContainText("Saved · rev-");
  const errorToast = page
    .getByRole("region", { name: /Notifications/i })
    .getByRole("listitem")
    .filter({ hasText: "The save of Demo workspace was refused." });
  await expect(errorToast).toHaveCount(1);

  await page.waitForTimeout(4500);
  await expect(errorToast).toBeVisible();

  await errorToast.getByRole("button", { name: "Close toast" }).click();
  await expect(errorToast).toHaveCount(0);
});
