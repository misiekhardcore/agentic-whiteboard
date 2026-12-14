import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { queryDb, signUpAndVerifyInDatabase, signUpWithAndVerifyInDatabase } from "./support";

test("a new person's account is a one-person organization with nobody to invite", async ({
  page,
}) => {
  const person = await signUpAndVerifyInDatabase(page, "Ada Personal");

  await page.goto("/dashboard/organization");
  await expect(page.getByText("New organization", { exact: true })).toBeVisible();
  await expect(page.getByText("Nothing here yet.").first()).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveCount(0);

  const rows = await queryDb<{ personal: boolean; members: number }>(
    `select o.personal,
            (select count(*)::int from member m where m.organization_id = o.id) as members
       from organization o
       join "user" u on u.id = o.id
      where u.email = $1`,
    [person.email],
  );

  expect(rows).toEqual([{ personal: true, members: 1 }]);
});

test("a person creates one organization, invites someone, changes their role and removes them", async ({
  page,
  browser,
}) => {
  const owner = await signUpAndVerifyInDatabase(page, "Ada Owner");

  await page.goto("/dashboard/organization");
  await expect(page.getByText("New organization", { exact: true })).toBeVisible();

  await page.getByLabel("Organization name").fill("Orbit Studio");
  await page.getByRole("button", { name: "Create organization" }).click();

  await expect(page.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
  await expect(page.getByText("your role is owner")).toBeVisible();
  await expect(page.locator("#main").getByText(owner.email, { exact: true })).toBeVisible();

  const inviteeEmail = `invitee-${randomUUID()}@example.com`;
  await page.getByLabel("Email").fill(inviteeEmail);
  await page.getByLabel("Role").selectOption("admin");
  await page.getByRole("button", { name: "Send invitation" }).click();

  await expect(page.getByText(`Invitation sent to ${inviteeEmail}.`)).toBeVisible();

  const invitations = await queryDb<{ id: string }>(
    `select id from invitation where lower(email) = lower($1) order by created_at desc limit 1`,
    [inviteeEmail],
  );
  const invitationId = invitations[0]?.id;
  if (invitationId === undefined) throw new Error("The invitation row was not written.");

  const inviteeContext = await browser.newContext();
  const inviteePage = await inviteeContext.newPage();

  try {
    await signUpWithAndVerifyInDatabase(inviteePage, { name: "Grace Member", email: inviteeEmail });
    await inviteePage.goto(`/invite/${invitationId}`);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
    await inviteePage.waitForURL((url) => url.pathname === "/dashboard");

    await inviteePage.goto("/dashboard/organization");
    await expect(inviteePage.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
    await expect(inviteePage.getByText("your role is admin")).toBeVisible();

    await page.reload();
    await expect(page.locator("#main").getByText(inviteeEmail, { exact: true })).toBeVisible();

    await page.getByLabel("Member role").selectOption("member");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Role updated.")).toBeVisible();

    const roles = await queryDb<{ role: string }>(
      `select m.role
         from member m
         join "user" u on u.id = m.user_id
         join organization o on o.id = m.organization_id
        where u.email = $1 and o.name = 'Orbit Studio'`,
      [inviteeEmail],
    );
    expect(roles.map((row) => row.role)).toEqual(["member"]);

    await page.getByRole("button", { name: "Remove" }).click();
    await expect(page.locator("#main").getByText(inviteeEmail, { exact: true })).toHaveCount(0);

    const kept = await queryDb<{ role: string; revoked: boolean }>(
      `select m.role, m.revoked_at is not null as revoked
         from member m
         join "user" u on u.id = m.user_id
         join organization o on o.id = m.organization_id
        where u.email = $1 and o.name = 'Orbit Studio'`,
      [inviteeEmail],
    );
    expect(kept).toEqual([{ role: "member", revoked: true }]);

    await inviteePage.goto("/dashboard/organization");
    await expect(inviteePage.getByText("New organization", { exact: true })).toBeVisible();
    await expect(inviteePage.getByText("Orbit Studio")).toHaveCount(0);
  } finally {
    await inviteeContext.close();
  }
});
