import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  expectFieldError,
  queryDb,
  setActiveOrganization,
  signUp,
  signUpWithEmail,
  toast,
} from "./support";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const png = (): Buffer => Buffer.from(PNG_BASE64, "base64");

test("a new person's personal organization has nobody to invite", async ({ page }) => {
  const person = await signUp(page, "Ada Personal");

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
  const owner = await signUp(page, "Ada Owner");

  await page.goto("/dashboard/organization");
  await expect(page.getByText("New organization", { exact: true })).toBeVisible();

  await page.getByLabel("Organization name").fill("Orbit Studio");
  await page.getByRole("button", { name: "Create organization" }).click();

  await expect(page.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
  await expect(toast(page, "Organization created.")).toBeVisible();
  await expect(page.getByText("your role is owner")).toBeVisible();
  await expect(page.locator("#main").getByText(owner.email, { exact: true })).toBeVisible();

  const inviteeEmail = `invitee-${randomUUID()}@example.com`;
  await page.getByLabel("Email").fill(inviteeEmail);
  await page.getByLabel("Role").selectOption("admin");
  await page.getByRole("button", { name: "Send invitation" }).click();

  await expect(toast(page, `Invitation sent to ${inviteeEmail}.`)).toBeVisible();

  await page.getByLabel("Email").fill("invitee@localhost");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expectFieldError(page, "Email", "Enter a valid email address.");

  const invitations = await queryDb<{ id: string }>(
    `select id from invitation where lower(email) = lower($1) order by created_at desc limit 1`,
    [inviteeEmail],
  );
  const invitationId = invitations[0]?.id;
  if (invitationId === undefined) throw new Error("The invitation row was not written.");

  const inviteeContext = await browser.newContext();
  const inviteePage = await inviteeContext.newPage();

  try {
    await signUpWithEmail(inviteePage, { name: "Grace Member", email: inviteeEmail });
    await inviteePage.goto(`/invite/${invitationId}`);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
    await inviteePage.waitForURL((url) => url.pathname === "/dashboard");

    await inviteePage.goto("/dashboard/organization");
    await expect(inviteePage.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
    await expect(inviteePage.getByText("your role is admin")).toBeVisible();

    await page.reload();
    await expect(page.locator("#main").getByText(inviteeEmail, { exact: true })).toBeVisible();

    await page.getByLabel("Member role").selectOption("member");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(toast(page, `Changed ${inviteeEmail} to member.`)).toBeVisible();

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
    await expect(toast(page, `Removed ${inviteeEmail}.`)).toBeVisible();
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

test("the owner renames the organization and sets its logo, and a member is refused the section", async ({
  page,
  browser,
}) => {
  await signUp(page, "Olga Owner");

  const name = `Orbit Studio ${randomUUID().slice(0, 8)}`;
  const renamed = `${name} Renamed`;

  await page.goto("/dashboard/organization");
  await page.getByLabel("Organization name").fill(name);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  const created = await queryDb<{ id: string; slug: string }>(
    `select id, slug from organization where name = $1`,
    [name],
  );
  const organizationId = created[0]?.id;
  const address = created[0]?.slug;
  if (organizationId === undefined || address === undefined) {
    throw new Error("The organization row was not written.");
  }

  const addressLine = page.getByText(address, { exact: true });
  await expect(addressLine).toBeVisible();

  await page.getByLabel("Organization name").fill(renamed);
  await page
    .getByLabel("Logo")
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png() });
  await page.getByRole("button", { name: "Save organization" }).click();
  await expect(toast(page, "Organization saved.")).toBeVisible();
  await expect(page.getByRole("heading", { name: renamed })).toBeVisible();
  await expect(addressLine).toBeVisible();

  const stored = await queryDb<{ name: string; logo: string | null }>(
    `select name, logo from organization where id = $1`,
    [organizationId],
  );
  expect(stored[0]?.name).toBe(renamed);
  expect(stored[0]?.logo).toMatch(/^\/api\/media\/[0-9a-f-]{36}$/);

  const mediaRows = await queryDb<{ organization_id: string; content_type: string }>(
    "select organization_id, content_type from media where organization_id = $1",
    [organizationId],
  );
  expect(mediaRows).toEqual([{ organization_id: organizationId, content_type: "image/png" }]);

  await page.reload();
  await page.getByRole("button", { name: "Organization menu" }).click();
  await expect(page.getByRole("menuitem").filter({ hasText: renamed })).toBeVisible();
  await page.keyboard.press("Escape");

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();

  try {
    const member = await signUp(memberPage, "Mo Member");
    await queryDb(
      `insert into member (id, organization_id, user_id, role)
         select $1, $2, id, 'member' from "user" where email = $3
       on conflict (organization_id, user_id) do nothing`,
      [randomUUID(), organizationId, member.email],
    );
    await setActiveOrganization(memberPage, organizationId);

    await memberPage.goto("/dashboard/organization");
    await expect(
      memberPage.getByRole("heading", { name: "That section is not available" }),
    ).toBeVisible();
    await expect(memberPage.getByRole("button", { name: "Save organization" })).toHaveCount(0);
    await expect(memberPage.getByLabel("Organization name")).toHaveCount(0);
    await memberPage.getByRole("button", { name: "Organization menu" }).click();
    await expect(memberPage.getByRole("menuitem").filter({ hasText: renamed })).toBeVisible();
  } finally {
    await memberContext.close();
  }
});

test("the owner saves a chat secret and sees a toast", async ({ page }) => {
  await signUp(page, "Sam Secret");
  const name = `Secret Studio ${randomUUID().slice(0, 8)}`;

  await page.goto("/dashboard/organization");
  await page.getByLabel("Organization name").fill(name);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  const chatForm = page
    .locator("form")
    .filter({ has: page.getByRole("heading", { name: "Chat model" }) });
  await chatForm.getByLabel("Model name").fill("gpt-4.1-mini");
  await chatForm.getByLabel("API key").fill("sk-e2e-1234");
  await chatForm.getByRole("button", { name: "Save chat secret" }).click();

  await expect(toast(page, "Chat secret saved.")).toBeVisible();
  await expect(chatForm.getByText(/••••1234/)).toBeVisible();
});
