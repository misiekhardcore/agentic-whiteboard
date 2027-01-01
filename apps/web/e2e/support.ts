import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { expect, type Locator, type Page } from "@playwright/test";
import { createDatabase } from "@v2/db";

import { deliverWebhook, E2E_PRICE_IDS, subscriptionUpdatedEvent } from "./billing-webhook";

export const PASSWORD = "e2e-password-123";

export function toast(page: Page, message: string | RegExp): Locator {
  return page.getByRole("region", { name: /Notifications/i }).getByText(message);
}

export function formError(form: Locator): Locator {
  return form.getByRole("alert");
}

export async function expectFieldError(
  page: Page,
  label: string,
  message: string | RegExp,
): Promise<void> {
  await expect(page.getByLabel(label)).toHaveAccessibleDescription(message);
}

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

const MAIL_CATCHER_URL = (process.env.E2E_MAIL_CATCHER_URL ?? "http://127.0.0.1:9002").replace(
  /\/$/,
  "",
);

const VERIFICATION_SUBJECT = "Verify your email address";

export async function queryDb<Row extends Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<Row[]> {
  const { pool } = createDatabase(DATABASE_URL);

  try {
    const result = await pool.query<Row>(sql, params);
    return result.rows;
  } finally {
    await pool.end();
  }
}

export type E2EPerson = { name: string; email: string; password: string };

type MailHeader = { id: string; subject: string };
type MailMessage = MailHeader & { body?: { text?: string; html?: string } };

function mailboxName(email: string): string {
  const at = email.indexOf("@");
  return at === -1 ? email : email.slice(0, at);
}

function mailboxPath(mailbox: string): string {
  return `${MAIL_CATCHER_URL}/api/v1/mailbox/${encodeURIComponent(mailbox)}`;
}

async function inbox(mailbox: string): Promise<MailHeader[]> {
  const response = await fetch(mailboxPath(mailbox));
  if (!response.ok) {
    throw new Error(`The mail catcher answered ${response.status} for the ${mailbox} mailbox.`);
  }
  return (await response.json()) as MailHeader[];
}

async function newestMessage(mailbox: string, subject: string): Promise<MailHeader> {
  const deadline = Date.now() + 20_000;

  while (Date.now() < deadline) {
    const matches = (await inbox(mailbox)).filter((message) => message.subject === subject);
    const newest = matches.at(-1);
    if (newest !== undefined) return newest;
    await sleep(250);
  }

  throw new Error(`No "${subject}" message reached the ${mailbox} mailbox.`);
}

function linkIn(message: MailMessage): string {
  const text = message.body?.text ?? "";
  const html = message.body?.html ?? "";
  const link = `${text}\n${html}`.match(/https?:\/\/[^\s"'<>]*verify-email[^\s"'<>]*/)?.[0];
  if (link === undefined) {
    throw new Error(`The "${message.subject}" message carries no verification link.`);
  }
  return link.replaceAll("&amp;", "&");
}

export async function readVerificationLink(email: string): Promise<string> {
  const mailbox = mailboxName(email);
  const header = await newestMessage(mailbox, VERIFICATION_SUBJECT);
  const response = await fetch(`${mailboxPath(mailbox)}/${encodeURIComponent(header.id)}`);
  if (!response.ok) {
    throw new Error(`The mail catcher answered ${response.status} for message ${header.id}.`);
  }
  return linkIn((await response.json()) as MailMessage);
}

async function createAccount(
  page: Page,
  { name, email }: { name: string; email: string },
): Promise<E2EPerson> {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": randomAddress() });

  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard");

  return { name, email, password: PASSWORD };
}

function randomAddress(): string {
  return `198.18.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
}

export async function signUp(page: Page, name = "E2E person"): Promise<E2EPerson> {
  return signUpWithEmail(page, { name, email: `e2e-${randomUUID()}@example.com` });
}

export async function markEmailVerifiedInDatabase(email: string): Promise<void> {
  await queryDb(`update "user" set email_verified = true where email = $1`, [email]);
}

export async function signUpWithEmail(
  page: Page,
  { name, email }: { name: string; email: string },
): Promise<E2EPerson> {
  const person = await createAccount(page, { name, email });
  await markEmailVerifiedInDatabase(email);
  return person;
}

export async function signUpUnverified(
  page: Page,
  { name, email }: { name: string; email: string },
): Promise<E2EPerson> {
  return createAccount(page, { name, email });
}

export async function joinDemoOrganization(email: string, role = "owner"): Promise<void> {
  await queryDb(
    `insert into member (id, organization_id, user_id, role)
       select $1, 'org_demo', id, $3 from "user" where email = $2
     on conflict (organization_id, user_id) do nothing`,
    [randomUUID(), email, role],
  );
}

export async function setActiveOrganization(page: Page, organizationId: string): Promise<void> {
  const response = await page.request.post("/api/auth/organization/set-active", {
    data: { organizationId },
    headers: { origin: new URL(page.url()).origin },
  });

  if (!response.ok()) {
    throw new Error(`set-active failed with ${response.status()}: ${await response.text()}`);
  }

  await page.reload();
}

export async function setActiveDemoOrganization(page: Page): Promise<void> {
  await setActiveOrganization(page, "org_demo");
}

export async function signIn(
  page: Page,
  { email, password }: { email: string; password: string },
): Promise<void> {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": randomAddress() });

  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard");
}

export async function enterDemoWorkspace(page: Page): Promise<E2EPerson> {
  const person = await signUp(page);
  await joinDemoOrganization(person.email);
  await setActiveDemoOrganization(page);
  return person;
}

export async function createWorkspaceFromIndex(page: Page, name: string): Promise<string> {
  await page.goto("/workspaces");
  const first = page.getByRole("button", { name: "Create your first workspace", exact: true });

  if (await first.isVisible()) {
    await first.click();
  } else {
    await page.getByRole("button", { name: "New workspace", exact: true }).click();
  }

  const dialog = page.getByRole("dialog", { name: "Create a new workspace" });
  await dialog.getByLabel("Workspace name").fill(name);
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);

  const id = new URL(page.url()).pathname.split("/").at(-1);
  if (id === undefined || id.length === 0) throw new Error("The workspace URL has no id.");
  return id;
}

export async function personMembership(
  email: string,
): Promise<{ userId: string; memberId: string }> {
  const rows = await queryDb<{ userId: string; memberId: string }>(
    `select u.id as "userId", m.id as "memberId"
       from "user" u
       join member m on m.user_id = u.id and m.organization_id = u.id
      where u.email = $1`,
    [email],
  );
  const row = rows[0];
  if (row === undefined) throw new Error("The person's personal membership was not written.");
  return row;
}

export async function upgradePersonalToPro(
  page: Page,
  email: string,
): Promise<{ userId: string; memberId: string }> {
  const membership = await personMembership(email);
  await deliverWebhook(
    page,
    subscriptionUpdatedEvent({
      ownerType: "person",
      ownerId: membership.userId,
      priceId: E2E_PRICE_IDS.pro,
    }),
  );
  return membership;
}

export async function upgradeOrganizationToPro(page: Page, organizationId: string): Promise<void> {
  await deliverWebhook(
    page,
    subscriptionUpdatedEvent({
      ownerType: "organization",
      ownerId: organizationId,
      priceId: E2E_PRICE_IDS.pro,
      seats: 10,
    }),
  );
}
