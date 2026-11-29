import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { queryDb, signUp, signUpWith } from "./support";

test("a person creates one organization, invites someone, changes their role and removes them", async ({
  page,
  browser,
}) => {
  const owner = await signUp(page, "Ada Owner");

  await page.goto("/dashboard/organization");
  // Card titles are styled text, not headings: match the card's own title.
  await expect(page.getByText("New organization", { exact: true })).toBeVisible();

  await page.getByLabel("Organization name").fill("Orbit Studio");
  await page.getByRole("button", { name: "Create organization" }).click();

  // The route re-renders for the now-active organization rather than sending
  // the person to a second page.
  await expect(page.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
  await expect(page.getByText("your role is owner")).toBeVisible();
  // The header also states the signed-in person; the member list is the main area.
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
    await signUpWith(inviteePage, { name: "Grace Member", email: inviteeEmail });
    await inviteePage.goto(`/invite/${invitationId}`);
    await inviteePage.getByRole("button", { name: "Accept invitation" }).click();
    await inviteePage.waitForURL((url) => url.pathname === "/workspaces");

    // Accepting makes the organization the invited person's active account.
    await inviteePage.goto("/dashboard/organization");
    await expect(inviteePage.getByRole("heading", { name: "Orbit Studio" })).toBeVisible();
    await expect(inviteePage.getByText("your role is admin")).toBeVisible();

    await page.reload();
    await expect(page.locator("#main").getByText(inviteeEmail, { exact: true })).toBeVisible();

    // The owner narrows the invitation's role after the fact.
    await page.getByLabel("Member role").selectOption("member");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Role updated.")).toBeVisible();

    const roles = await queryDb<{ role: string }>(
      `select m.role from member m join "user" u on u.id = m.user_id where u.email = $1`,
      [inviteeEmail],
    );
    expect(roles.map((row) => row.role)).toEqual(["member"]);

    // Removing the member ends their access on the next request: their session
    // still names the organization, and it resolves to their personal account.
    await page.getByRole("button", { name: "Remove" }).click();
    // The removed row unmounts with its form state, so the notice cannot
    // outlive it; the observable result is the member disappearing.
    await expect(page.locator("#main").getByText(inviteeEmail, { exact: true })).toHaveCount(0);

    await inviteePage.goto("/dashboard/organization");
    await expect(inviteePage.getByText("New organization", { exact: true })).toBeVisible();
    await expect(inviteePage.getByText("Orbit Studio")).toHaveCount(0);
  } finally {
    await inviteeContext.close();
  }
});
