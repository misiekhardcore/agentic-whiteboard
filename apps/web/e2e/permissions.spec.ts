import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  createWorkspaceFromIndex,
  joinDemoOrganization,
  queryDb,
  setActiveDemoOrganization,
  setActiveOrganization,
  signUp,
  upgradeOrganizationToPro,
} from "./support";

const modifier = process.platform === "darwin" ? "Meta" : "Control";

test("a member can edit and share a workspace, and an outsider cannot find it", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  await signUp(page, "Olga Owner");
  const organizationName = `Permissions ${randomUUID().slice(0, 8)}`;
  await page.goto("/dashboard/organization");
  await page.getByLabel("Organization name").fill(organizationName);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: organizationName })).toBeVisible();

  const organizations = await queryDb<{ id: string }>(
    "select id from organization where name = $1",
    [organizationName],
  );
  const organizationId = organizations[0]?.id;
  if (organizationId === undefined) throw new Error("The organization row was not written.");

  await upgradeOrganizationToPro(page, organizationId);
  await setActiveOrganization(page, organizationId);
  const workspaceId = await createWorkspaceFromIndex(page, "Member share room");
  await expect(page.getByRole("heading", { name: "Member share room", exact: true })).toBeVisible();

  const memberContext = await browser.newContext();
  try {
    const memberPage = await memberContext.newPage();
    const member = await signUp(memberPage, "Mia Member");
    await queryDb(
      `insert into member (id, organization_id, user_id, role)
         select $1, $2, id, 'member' from "user" where email = $3
       on conflict (organization_id, user_id) do nothing`,
      [randomUUID(), organizationId, member.email],
    );
    await setActiveOrganization(memberPage, organizationId);
    await memberPage.goto(`/workspaces/${workspaceId}`);
    await expect(
      memberPage.getByRole("region", { name: "Document" }).locator(".connection-status"),
    ).toHaveText("Live", { timeout: 30_000 });

    const editor = memberPage.locator(".ProseMirror");
    await expect(editor).toBeVisible();
    const stamp = `Member edit ${Date.now()}`;
    await editor.click();
    await memberPage.keyboard.press(`${modifier}+a`);
    await memberPage.keyboard.press("Backspace");
    await memberPage.keyboard.type(stamp);
    await expect(editor).toContainText(stamp);

    await memberPage.getByRole("button", { name: "Workspace actions" }).click();
    await memberPage.getByRole("menuitem", { name: "Share", exact: true }).click();
    const dialog = memberPage.getByRole("dialog", { name: "Share workspace" });
    await dialog.getByRole("button", { name: "Create link" }).click();
    await expect(dialog).toContainText(`Shared · created by ${member.name}`);

    const links = await queryDb<{ token: string; created_by_user_id: string }>(
      "select token, created_by_user_id from workspace_share_link where workspace_id = $1",
      [workspaceId],
    );
    const people = await queryDb<{ id: string }>(`select id from "user" where email = $1`, [
      member.email,
    ]);
    expect(links[0]?.created_by_user_id).toBe(people[0]?.id);
    expect(links[0]?.token.length).toBeGreaterThan(20);

    const outsiderContext = await browser.newContext();
    try {
      const outsiderPage = await outsiderContext.newPage();
      await signUp(outsiderPage, "Otto Outsider");
      await outsiderPage.goto(`/workspaces/${workspaceId}`);
      await expect(
        outsiderPage.getByRole("heading", { name: "That workspace could not be found" }),
      ).toBeVisible();
    } finally {
      await outsiderContext.close();
    }
  } finally {
    await memberContext.close();
  }
});

test("an archived workspace is read-only and offers no share control", async ({ page }) => {
  const person = await signUp(page, "Ari Archive");
  await joinDemoOrganization(person.email);
  await setActiveDemoOrganization(page);
  await page.goto("/workspaces/ws_demo_archived");

  await expect(
    page.getByRole("alert").filter({ hasText: "This workspace is archived" }),
  ).toBeVisible();
  await expect(page.locator(".ProseMirror")).toHaveAttribute("contenteditable", "false");

  await page.getByRole("button", { name: "Workspace actions" }).click();
  await expect(page.getByRole("menuitem", { name: "Restore", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Share", exact: true })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Rename", exact: true })).toHaveCount(0);

  expect(
    await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
      "ws_demo_archived",
    ]),
  ).toEqual([]);
});
