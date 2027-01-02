import { expect, test } from "@playwright/test";
import { DEFAULT_PLAN_ID, PLANS, planById } from "@v2/capabilities";

import { formatCreditsPerMonth, formatPrice } from "../src/ui/billing/formatPlan";

import { deliverWebhook, E2E_PRICE_IDS, subscriptionUpdatedEvent } from "./billing-webhook";
import {
  formError,
  joinDemoOrganization,
  queryDb,
  setActiveDemoOrganization,
  signUp,
} from "./support";

const free = planById(DEFAULT_PLAN_ID);

if (free === null) throw new Error("The free plan is missing from the catalog");

test("a new personal organization lands on the free plan and the page reads the catalog", async ({
  page,
}) => {
  await signUp(page, "Bella Billing");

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
  const person = await signUp(page, "Priya Plan");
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

test("a checkout refusal stays inline in the plan form", async ({ page }) => {
  await signUp(page, "Bella Refusal");
  await page.goto("/dashboard/billing");
  await page.waitForFunction(() => {
    const input = document.querySelector('input[name="planId"]');
    return (
      input !== null && Object.getOwnPropertyNames(input).some((key) => key.startsWith("__react"))
    );
  });
  await page.waitForLoadState("networkidle");

  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Upgrade", exact: true }) })
    .first();
  await form.locator('input[name="planId"]').evaluate((input) => {
    if (input instanceof HTMLInputElement) input.value = "missing-plan";
  });
  await form.getByRole("button", { name: "Upgrade", exact: true }).click();

  await expect(formError(form)).toContainText("Choose a plan.");
});

test("a member reads the plan but is offered no controls", async ({ page }) => {
  const person = await signUp(page, "Mia Member");
  await joinDemoOrganization(person.email, "member");
  await setActiveDemoOrganization(page);

  await page.goto("/dashboard/billing");

  await expect(
    page.getByText("Only owners and admins can change the plan.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Upgrade" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Manage card and cancellation" })).toHaveCount(0);
});
