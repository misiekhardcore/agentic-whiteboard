import { expect, test } from "@playwright/test";

import { signUpAndVerifyInDatabase } from "./support";

test("a stranger reads what this is before signing up", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: /agentic workspace/i })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Plans that grow the way your board does" }),
  ).toBeVisible();
  await expect(page.getByRole("contentinfo")).toBeVisible();
});

test("choosing a plan carries it through sign-up", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("tab", { name: "Team" }).click();
  await page.getByRole("link", { name: "Choose Team" }).click();

  await page.waitForURL((url) => url.pathname === "/sign-up");
  const redirectTo = new URL(page.url()).searchParams.get("redirectTo");
  expect(redirectTo).toBe("/dashboard/billing?plan=team");
});

test("a signed-in visit to the root opens the dashboard", async ({ page }) => {
  await signUpAndVerifyInDatabase(page);

  await page.goto("/");

  await page.waitForURL((url) => url.pathname === "/dashboard");
  await expect(page.getByRole("heading", { name: "What are we planning today?" })).toBeVisible();
});
