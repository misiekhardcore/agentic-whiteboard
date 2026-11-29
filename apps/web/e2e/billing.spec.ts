import { expect, test } from "@playwright/test";
import { DEFAULT_PLAN_ID, PLANS, planById } from "@v2/capabilities";

import { formatCreditsPerMonth, formatPrice } from "../src/ui/billing/formatPlan";

import { joinDemoAccount, setActiveDemoAccount, signUp } from "./support";

const free = planById(DEFAULT_PLAN_ID);

if (free === null) throw new Error("The free plan is missing from the catalog");

test("a new account lands on the free plan and the page reads the catalog", async ({ page }) => {
  await signUp(page, "Bella Billing");

  await page.goto("/dashboard/billing");
  await expect(page.getByRole("heading", { name: "Billing" })).toBeVisible();

  // The free plan comes from the trigger that granted it, not from this page.
  await expect(page.getByText(`${free.name} plan`, { exact: true })).toBeVisible();
  await expect(page.getByText(formatCreditsPerMonth(free.creditsPerMonth)).first()).toBeVisible();

  for (const plan of PLANS.filter((candidate) => candidate.audiences.includes("person"))) {
    await expect(page.getByText(plan.name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(formatPrice(plan), { exact: true }).first()).toBeVisible();
  }

  await page.getByRole("link", { name: "View invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices" })).toBeVisible();
  await expect(page.getByText("No invoices yet.")).toBeVisible();
});

test("a member reads the plan but is offered no controls", async ({ page }) => {
  const person = await signUp(page, "Mia Member");
  await joinDemoAccount(person.email, "member");
  await setActiveDemoAccount(page);

  await page.goto("/dashboard/billing");

  await expect(
    page.getByText("Only owners and admins can change the plan.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Upgrade" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage card and cancellation" })).toHaveCount(0);
});
