import { expect, test } from "@playwright/test";
import { creditsForTokens, defaultPlan } from "@v2/capabilities";

import { STUB_INPUT_TOKENS, STUB_OUTPUT_TOKENS } from "./agent-usage";
import { queryDb, signUp } from "./support";

const CHARGED_PER_PROMPT = creditsForTokens(STUB_INPUT_TOKENS + STUB_OUTPUT_TOKENS);
const free = defaultPlan();

type UsageRow = { used: number; reserved: number };

async function personalMembership(email: string): Promise<{ userId: string; memberId: string }> {
  const rows = await queryDb<{ user_id: string; member_id: string }>(
    `select u.id as user_id, m.id as member_id
       from "user" u
       join member m on m.user_id = u.id and m.organization_id = u.id
      where u.email = $1`,
    [email],
  );

  const row = rows[0];
  if (row === undefined) throw new Error(`No personal membership for ${email}.`);
  return { userId: row.user_id, memberId: row.member_id };
}

async function usageOf(memberId: string): Promise<UsageRow[]> {
  return queryDb<UsageRow>(
    `select used, reserved from credit_usage where member_id = $1 order by period_start desc`,
    [memberId],
  );
}

async function reservationsOf(memberId: string): Promise<number> {
  const rows = await queryDb<{ count: number }>(
    `select count(*)::int as count from credit_reservation where member_id = $1`,
    [memberId],
  );
  return rows[0]?.count ?? -1;
}

test("one prompt charges the person's credits and settles the reservation", async ({ page }) => {
  test.setTimeout(180_000);

  const person = await signUp(page, "Cleo Credits");
  const { memberId } = await personalMembership(person.email);

  await page.goto("/workspaces");
  await page.getByRole("button", { name: "Create your first workspace" }).click();
  await page.getByLabel("Workspace name").fill("Credit ledger");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  expect(await usageOf(memberId)).toEqual([]);
  expect(await reservationsOf(memberId)).toBe(0);

  await page.getByLabel("Message the agent").fill("Add a card to the canvas.");
  await expect(page.getByRole("button", { name: "Send" })).toBeEnabled();
  await page.getByRole("button", { name: "Send" }).click();

  await expect
    .poll(async () => (await usageOf(memberId))[0], { timeout: 120_000 })
    .toEqual({ used: CHARGED_PER_PROMPT, reserved: 0 });

  expect(await reservationsOf(memberId)).toBe(0);
});

test("an exhausted allowance shows the refusal and sends nothing", async ({ page }) => {
  const person = await signUp(page, "Eli Exhausted");
  const { userId, memberId } = await personalMembership(person.email);

  await queryDb(
    `insert into credit_usage (member_id, period_start, used, reserved)
       select $1, e.period_start, $2, 0
         from entitlement e
        where e.owner_type = 'person' and e.owner_id = $3
     on conflict (member_id, period_start)
       do update set used = excluded.used, reserved = excluded.reserved`,
    [memberId, free.creditsPerMonth, userId],
  );

  await page.goto("/");

  await expect(page.getByTestId("credits-exhausted")).toContainText(
    `You have 0 of ${free.creditsPerMonth} credits left`,
  );
  await expect(page.getByLabel("Message the agent")).toHaveCount(0);
  await expect(page.getByTestId("run-budget")).toContainText(
    `${free.creditsPerMonth} of ${free.creditsPerMonth} credits used`,
  );

  expect(await usageOf(memberId)).toEqual([{ used: free.creditsPerMonth, reserved: 0 }]);
});
