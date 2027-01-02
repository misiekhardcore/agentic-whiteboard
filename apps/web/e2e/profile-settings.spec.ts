import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  PASSWORD,
  expectFieldError,
  formError,
  joinDemoOrganization,
  queryDb,
  setActiveDemoOrganization,
  signIn,
  signUp,
  toast,
} from "./support";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const png = (): Buffer => Buffer.from(PNG_BASE64, "base64");

async function openSettings(page: Page): Promise<void> {
  await page.goto("/dashboard/settings");
  await expect(page.getByRole("heading", { name: "Profile", level: 1 })).toBeVisible();
}

async function saveProfile(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Save profile" }).click();
}

async function pickOption(page: Page, label: string, option: string): Promise<void> {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

test("a person renames themselves and the name reaches the header, the members list and the row", async ({
  page,
}) => {
  const person = await signUp(page, "Ada Old");
  await joinDemoOrganization(person.email);
  await setActiveDemoOrganization(page);

  await openSettings(page);
  await expect(page.getByRole("navigation", { name: "Settings sections" })).toBeVisible();
  await page.getByLabel("Display name").fill("Ada New");
  await saveProfile(page);
  await expect(toast(page, "Profile saved.")).toBeVisible();

  await expect(page.getByRole("button", { name: "Organization menu" })).toContainText("Ada New");

  const rows = await queryDb<{ name: string; image: string | null }>(
    `select name, image from "user" where email = $1`,
    [person.email],
  );
  expect(rows).toEqual([{ name: "Ada New", image: null }]);

  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("Ada New");

  await page.goto("/dashboard/organization");
  await expect(page.locator("#main").getByText("Ada New (you)")).toBeVisible();
});

test("a picture uploads, shows in the header, survives a reload and leaves the initials when removed", async ({
  page,
}) => {
  const person = await signUp(page, "Grace Hopper");
  await openSettings(page);
  await expect(page.getByText("No picture yet; your initials stand in.")).toBeVisible();

  await page
    .getByLabel("Picture")
    .setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer: png() });
  await saveProfile(page);
  await expect(toast(page, "Profile saved.")).toBeVisible();

  const organizationMenu = page.getByRole("button", { name: "Organization menu" });
  await expect(organizationMenu.locator("img")).toHaveAttribute("src", /^\/api\/media\//);
  await expect(
    page.getByText("Your picture shows in the header and beside your comments."),
  ).toBeVisible();

  const stored = await queryDb<{ image: string | null }>(
    `select image from "user" where email = $1`,
    [person.email],
  );
  expect(stored[0]?.image?.startsWith("/api/media/")).toBe(true);

  await page.reload();
  await expect(organizationMenu.locator("img")).toHaveAttribute("src", /^\/api\/media\//);

  await page.getByLabel("Remove the current picture").check();
  await saveProfile(page);
  await expect(toast(page, "Profile saved.")).toBeVisible();
  await expect(organizationMenu.locator("img")).toHaveCount(0);
  await expect(page.getByText("No picture yet; your initials stand in.")).toBeVisible();

  const after = await queryDb<{ image: string | null }>(
    `select image from "user" where email = $1`,
    [person.email],
  );
  expect(after).toEqual([{ image: null }]);
});

test("a file that is not an image is refused with the types the app can show, and nothing is stored", async ({
  page,
}) => {
  const person = await signUp(page, "Nadia Notes");
  await openSettings(page);

  await page.getByLabel("Picture").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not an image"),
  });
  await saveProfile(page);

  const profileForm = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Save profile" }) });
  await expect(formError(profileForm)).toContainText(
    "Choose an image the app can show: PNG, JPEG, GIF, WebP or AVIF.",
  );

  const rows = await queryDb<{ image: string | null }>(
    `select image from "user" where email = $1`,
    [person.email],
  );
  expect(rows).toEqual([{ image: null }]);
});

test("the theme lands on the document, survives a reload and is saved on the person", async ({
  page,
}) => {
  const person = await signUp(page, "Theo Theme");
  await openSettings(page);

  await pickOption(page, "Theme", "Dark");
  await page.getByLabel("Time zone").fill("Europe/Warsaw");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(toast(page, "Preferences saved.")).toBeVisible();

  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  expect(await page.evaluate(() => window.localStorage.getItem("theme"))).toBe("dark");

  const rows = await queryDb<{ theme: string; time_zone: string }>(
    `select us.theme, us.time_zone
       from user_settings us
       join "user" u on u.id = us.user_id
      where u.email = $1`,
    [person.email],
  );
  expect(rows).toEqual([{ theme: "dark", time_zone: "Europe/Warsaw" }]);

  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("a saved theme paints on a browser that never chose one", async ({ page, browser }) => {
  const person = await signUp(page, "Tess Theme");
  await openSettings(page);

  await pickOption(page, "Theme", "Dark");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(toast(page, "Preferences saved.")).toBeVisible();

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();

  try {
    await otherPage.goto("/sign-in");
    expect(await otherPage.evaluate(() => window.localStorage.getItem("theme"))).toBeNull();

    await signIn(otherPage, person);

    await expect(otherPage.locator("html")).toHaveClass(/\bdark\b/);
    await otherPage.goto("/dashboard/settings");
    await expect(otherPage.getByRole("combobox", { name: "Theme" })).toContainText("Dark");
  } finally {
    await otherContext.close();
  }
});

test("changing the password needs the current one, ends the other session and keeps this one", async ({
  page,
  browser,
}) => {
  const person = await signUp(page, "Pat Security");
  const newPassword = "e2e-changed-password-789";

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();

  try {
    await signIn(otherPage, person);

    await openSettings(page);
    await page.getByLabel("Current password").fill("definitely-wrong");
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm the new password").fill(newPassword);
    await page.getByRole("button", { name: "Change password" }).click();
    await expectFieldError(page, "Current password", "That current password is not right.");

    const untouched = await queryDb<{ sessions: number }>(
      `select count(*)::int as sessions
         from session s
         join "user" u on u.id = s.user_id
        where u.email = $1`,
      [person.email],
    );
    expect(untouched[0]?.sessions).toBeGreaterThan(1);

    await page.getByLabel("Current password").fill(PASSWORD);
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm the new password").fill(newPassword);
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(toast(page, "Password changed. Every other session has ended.")).toBeVisible();

    await otherPage.goto("/workspaces");
    await otherPage.waitForURL((url) => url.pathname === "/sign-in");

    await page.reload();
    await expect(page.getByRole("heading", { name: "Profile", level: 1 })).toBeVisible();

    const replayed = await browser.newContext();

    try {
      const replayPage = await replayed.newPage();
      await signIn(replayPage, { email: person.email, password: newPassword });
      await expect(
        replayPage.getByRole("heading", { name: "What are we planning today?" }),
      ).toBeVisible();
    } finally {
      await replayed.close();
    }
  } finally {
    await otherContext.close();
  }
});

test("a person who signs in with a provider gets no password form, and still signs out everywhere", async ({
  page,
}) => {
  const person = await signUp(page, "Ola Provider");

  await queryDb(
    `delete from account
      where provider_id = 'credential'
        and user_id = (select id from "user" where email = $1)`,
    [person.email],
  );

  await openSettings(page);
  await expect(page.getByText("You sign in with a provider")).toBeVisible();
  await expect(page.getByLabel("Current password")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.waitForURL((url) => url.pathname === "/sign-in");
});

test("sign out everywhere returns this session to sign in and the old cookie no longer works", async ({
  page,
  browser,
}) => {
  const person = await signUp(page, "Sonia Sessions");
  const oldCookie = await page.context().storageState();

  await openSettings(page);
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page.waitForURL((url) => url.pathname === "/sign-in");

  const replayed = await browser.newContext({ storageState: oldCookie });
  const replayPage = await replayed.newPage();

  try {
    await replayPage.goto("/workspaces");
    await replayPage.waitForURL((url) => url.pathname === "/sign-in");
  } finally {
    await replayed.close();
  }

  expect(person.email).toContain("@example.com");
});

test("the header lists every organization with its role, switches between them and keeps the last one", async ({
  page,
}) => {
  const person = await signUp(page, "Ann Member");
  await joinDemoOrganization(person.email);

  await page.goto("/dashboard");
  const menu = page.getByRole("button", { name: "Organization menu" });
  await expect(menu).toContainText("Ann Member");

  await menu.click();
  await expect(page.getByText("Your organizations")).toBeVisible();
  await expect(page.getByRole("menuitem").filter({ hasText: "Ann Member" })).toContainText(
    "Personal",
  );
  await expect(page.getByRole("menuitem").filter({ hasText: "Demo organization" })).toContainText(
    "owner",
  );
  await expect(
    page.getByRole("menuitem").filter({ hasText: "Ann Member" }).getByRole("button"),
  ).toHaveAttribute("aria-current", "true");

  await page.getByRole("menuitem").filter({ hasText: "Demo organization" }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard");
  await expect(menu).toContainText("Ann Member");

  await page.reload();
  await menu.click();
  await expect(
    page.getByRole("menuitem").filter({ hasText: "Demo organization" }).getByRole("button"),
  ).toHaveAttribute("aria-current", "true");

  const rows = await queryDb<{ active_organization_id: string | null }>(
    `select s.active_organization_id
       from session s
       join "user" u on u.id = s.user_id
      where u.email = $1`,
    [person.email],
  );
  expect(rows.some((row) => row.active_organization_id === "org_demo")).toBe(true);
});
