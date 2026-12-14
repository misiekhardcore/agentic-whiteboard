import { expect, test } from "@playwright/test";
import { DEFAULT_PLAN_ID, PLANS, planById } from "@v2/capabilities";

import { formatCreditsPerMonth, formatPrice } from "../src/ui/billing/formatPlan";

import { deliverWebhook, E2E_PRICE_IDS, subscriptionUpdatedEvent } from "./billing-webhook";
import {
  joinDemoAccount,
  queryDb,
  setActiveDemoAccount,
  signUpAndVerifyInDatabase,
} from "./support";

const free = planById(DEFAULT_PLAN_ID);

if (free === null) throw new Error("The free plan is missing from the catalog");

test("a new account lands on the free plan and the page reads the catalog", async ({ page }) => {
  await signUpAndVerifyInDatabase(page, "Bella Billing");

  await page.goto("/dashboard/billing");
  await expect(page.getByRole("heading", { name: "Billing" })).toBeVisible();

  await expect(page.locator("#main").getByText(`${free.name} plan`, { exact: true })).toBeVisible();
  await expect(page.getByText(formatCreditsPerMonth(free.creditsPerMonth)).first()).toBeVisible();

  for (const plan of PLANS.filter((candidate) => candidate.audiences.includes("person"))) {
    await expect(page.getByText(plan.name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(formatPrice(plan), { exact: true }).first()).toBeVisible();
  }

  await page.getByRole("link", { name: "View invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices" })).toBeVisible();
  await expect(page.getByText("No invoices yet.")).toBeVisible();
});

test("a paid subscription changes the plan and the allowance", async ({ page }) => {
  const person = await signUpAndVerifyInDatabase(page, "Priya Plan");
  const people = await queryDb<{ id: string }>(`select id from "user" where email = $1`, [
    person.email,
  ]);
  const ownerId = people[0]?.id;
  if (ownerId === undefined) throw new Error("The person row was not written.");

  await page.goto("/dashboard/billing");
  await expect(page.locator("#main").getByText(`${free.name} plan`, { exact: true })).toBeVisible();

  await deliverWebhook(
    page,
    subscriptionUpdatedEvent({ ownerType: "person", ownerId, priceId: E2E_PRICE_IDS.pro }),
  );

  const pro = planById("pro");
  if (pro === null) throw new Error("The pro plan is missing from the catalog");

  await page.reload();
  await expect(page.locator("#main").getByText(`${pro.name} plan`, { exact: true })).toBeVisible();
  await expect(page.getByText(formatCreditsPerMonth(pro.creditsPerMonth)).first()).toBeVisible();

  const entitlements = await queryDb<{ plan_id: string; seats: number }>(
    `select plan_id, seats from entitlement where owner_type = 'person' and owner_id = $1`,
    [ownerId],
  );
  expect(entitlements).toEqual([{ plan_id: "pro", seats: 1 }]);

  const budget = await page.request.get("/api/agent/budget");
  expect(await budget.json()).toMatchObject({ budget: { limit: pro.creditsPerMonth } });
});

test("a delivery whose signature does not match is refused and writes nothing", async ({
  request,
}) => {
  const id = `evt_e2e_rejected_${Date.now()}`;
  const event = subscriptionUpdatedEvent({
    id,
    ownerType: "person",
    ownerId: "person-with-a-bad-signature",
    priceId: E2E_PRICE_IDS.pro,
  });

  const response = await request.post("/api/billing/webhook", {
    data: event.payload,
    headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
  });

  expect(response.status()).toBe(400);
  expect(await queryDb(`select event_id from billing_event where event_id = $1`, [id])).toEqual([]);
});

test("a member reads the plan but is offered no controls", async ({ page }) => {
  const person = await signUpAndVerifyInDatabase(page, "Mia Member");
  await joinDemoAccount(person.email, "member");
  await setActiveDemoAccount(page);

  await page.goto("/dashboard/billing");

  await expect(
    page.getByText("Only owners and admins can change the plan.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Upgrade" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage card and cancellation" })).toHaveCount(0);
});
