import { expect, test } from "@playwright/test";

import {
  enterDemoWorkspace,
  formError,
  joinDemoOrganization,
  setActiveDemoOrganization,
  signUp,
  toast,
} from "./support";

test("the index creates a named workspace from a dialog and lands in it", async ({ page }) => {
  await signUp(page);
  await page.goto("/workspaces");

  await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No workspaces yet" })).toBeVisible();

  await page.getByRole("button", { name: "Create your first workspace" }).click();
  await page.getByLabel("Workspace name").fill("Onboarding plan");
  await page.getByLabel("Description", { exact: false }).fill("The first-run flow.");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  await expect(toast(page, "Created workspace “Onboarding plan”.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Onboarding plan" })).toBeVisible();

  await page.getByRole("link", { name: "← All workspaces" }).click();
  await expect(page.getByRole("heading", { name: "Onboarding plan" })).toBeVisible();
  await expect(page.getByText("The first-run flow.")).toBeVisible();
});

test("the index searches names and preview text, and explains an empty result", async ({
  page,
}) => {
  await enterDemoWorkspace(page);
  await page.goto("/workspaces");

  const search = page.getByLabel("Search workspaces by name or description");
  const card = page.getByRole("heading", { name: "Demo workspace" });

  await expect(card).toBeVisible();

  await search.fill("ROOM OWNER");
  await expect(card).toBeVisible();
  await expect(page.getByText("1 of 1 match", { exact: false })).toBeVisible();

  await search.fill("nothing matches this");
  await expect(page.getByRole("heading", { name: "Demo workspace" })).toHaveCount(0);
  await expect(page.getByText("Clear the search to see all 1 again.")).toBeVisible();

  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(card).toBeVisible();
});

test("a member does not see Members, and the route answers as missing", async ({
  page,
  browser,
}) => {
  await enterDemoWorkspace(page);
  await page.goto("/dashboard/settings");
  await expect(
    page
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name: "Members" }),
  ).toBeVisible();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();

  try {
    const member = await signUp(memberPage, "Grace Member");
    await joinDemoOrganization(member.email, "member");
    await setActiveDemoOrganization(memberPage);

    await memberPage.goto("/dashboard/settings");
    await expect(
      memberPage
        .getByRole("navigation", { name: "Settings sections" })
        .getByRole("link", { name: "Members" }),
    ).toHaveCount(0);

    await memberPage.goto("/dashboard/organization");
    await expect(
      memberPage.getByRole("heading", { name: "That section is not available" }),
    ).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

test("the free plan refuses a fourth workspace and a delete frees a slot", async ({ page }) => {
  await signUp(page, "Fiona Free");

  for (const name of ["First plan", "Second plan", "Third plan"]) {
    await page.goto("/workspaces");
    await page.getByRole("button", { name: "New workspace", exact: true }).click();
    await page.getByLabel("Workspace name").fill(name);
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/workspaces\/[^/]+$/);
    await expect(toast(page, `Created workspace “${name}”.`)).toBeVisible();
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }

  await page.goto("/workspaces");
  await expect(
    page.getByText("This organization is at its workspace limit", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("3 of 3 workspaces are in use on the Free plan.")).toBeVisible();

  await page.goto("/dashboard/billing");
  await expect(page.locator("dd").filter({ hasText: "3 of 3" })).toBeVisible();

  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a new workspace" });
  await dialog.getByLabel("Workspace name").fill("Fourth plan");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(formError(dialog)).toContainText(
    "This organization has 3 of 3 workspaces on the Free plan.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("link", { name: /Fourth plan/ })).toHaveCount(0);

  await page.getByRole("link", { name: /Second plan/ }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);
  await page.getByRole("button", { name: "Workspace actions" }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/workspaces");

  await expect(page.getByRole("link", { name: /Second plan/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /First plan/ })).toBeVisible();
  await expect(
    page.getByText("This organization is at its workspace limit", { exact: false }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "New workspace", exact: true }).click();
  await page.getByLabel("Workspace name").fill("Fourth plan");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);
  await expect(toast(page, "Created workspace “Fourth plan”.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fourth plan" })).toBeVisible();

  await page.goto("/workspaces");
  await expect(page.getByText("3 of 3 workspaces are in use on the Free plan.")).toBeVisible();
});
