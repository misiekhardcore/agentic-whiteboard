import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  enterDemoWorkspace,
  queryDb,
  readVerificationLink,
  signUpUnverified,
  toast,
} from "./support";

function address(prefix: string): string {
  return `${prefix}-${randomUUID()}@example.com`;
}

async function verifiedAt(email: string): Promise<boolean> {
  const rows = await queryDb<{ verified: boolean }>(
    `select email_verified as verified from "user" where email = $1`,
    [email],
  );
  return rows[0]?.verified === true;
}

test("the sign-up mail carries a link that verifies the address", async ({ page }) => {
  const email = address("verify");
  await signUpUnverified(page, { name: "Vera Verify", email });

  expect(await verifiedAt(email)).toBe(false);

  await page.goto(await readVerificationLink(email));
  await page.waitForURL((url) => url.pathname === "/dashboard");

  await expect.poll(() => verifiedAt(email)).toBe(true);
});

test("an unverified person resends the verification link and sees a toast", async ({ page }) => {
  const email = address("resend");
  await signUpUnverified(page, { name: "Rita Resend", email });

  await page.goto("/dashboard/organization");
  await page.getByRole("button", { name: "Resend verification email" }).click();

  await expect(toast(page, "Verification link sent. Check that inbox.")).toBeVisible();
});

test("a verification link verifies the address and gives a fresh browser no session", async ({
  page,
  browser,
}) => {
  const email = address("once");
  await signUpUnverified(page, { name: "Ola Once", email });
  const link = await readVerificationLink(email);

  const reader = await browser.newContext();
  const readerPage = await reader.newPage();

  try {
    await readerPage.goto(link);
    await expect.poll(() => verifiedAt(email)).toBe(true);

    await readerPage.goto(link);
    await readerPage.waitForURL((url) => url.pathname === "/");
    await readerPage.goto("/dashboard");
    await readerPage.waitForURL((url) => url.pathname === "/sign-in");
    expect(await verifiedAt(email)).toBe(true);
  } finally {
    await reader.close();
  }
});

test("an unverified session is told to verify before accepting an invitation", async ({
  page,
  browser,
}) => {
  const inviter = await enterDemoWorkspace(page);
  const email = address("invitee");
  const invitationId = `inv_e2e_${randomUUID()}`;

  await queryDb(
    `insert into invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       select $1, 'org_demo', $2, 'admin', 'pending', now() + interval '1 day', id
         from "user" where email = $3`,
    [invitationId, email, inviter.email],
  );

  const inviteeContext = await browser.newContext();
  const inviteePage = await inviteeContext.newPage();

  try {
    await signUpUnverified(inviteePage, { name: "Una Unverified", email });
    await inviteePage.goto(`/invite/${invitationId}`);

    await expect(
      inviteePage.getByText(
        `Verify ${email} before accepting. The verification link is in that inbox.`,
      ),
    ).toBeVisible();
    await expect(inviteePage.getByRole("button", { name: "Accept invitation" })).toHaveCount(0);
  } finally {
    await inviteeContext.close();
  }
});
