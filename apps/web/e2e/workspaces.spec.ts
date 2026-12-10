import { expect, test } from "@playwright/test";

import { enterDemoWorkspace, joinDemoAccount, setActiveDemoAccount, signUp } from "./support";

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
    await joinDemoAccount(member.email, "member");
    await setActiveDemoAccount(memberPage);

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
