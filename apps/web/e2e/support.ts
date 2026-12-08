import { randomUUID } from "node:crypto";

import { type Page } from "@playwright/test";
import { createDatabase } from "@v2/db";

export const PASSWORD = "e2e-password-123";

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:54322/agentic_whiteboard_v2";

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

export async function signUp(page: Page, name = "E2E person"): Promise<E2EPerson> {
  return signUpWith(page, { name, email: `e2e-${randomUUID()}@example.com` });
}

function randomAddress(): string {
  return `198.18.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
}

export async function signUpWith(
  page: Page,
  { name, email }: { name: string; email: string },
): Promise<E2EPerson> {
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": randomAddress() });

  await page.goto("/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL((url) => url.pathname === "/workspaces");

  await queryDb(`update "user" set email_verified = true where email = $1`, [email]);

  return { name, email, password: PASSWORD };
}

export async function joinDemoAccount(email: string, role = "owner"): Promise<void> {
  await queryDb(
    `insert into member (id, organization_id, user_id, role)
       select $1, 'acct_demo', id, $3 from "user" where email = $2
     on conflict (organization_id, user_id) do nothing`,
    [randomUUID(), email, role],
  );
}

export async function setActiveDemoAccount(page: Page): Promise<void> {
  const response = await page.request.post("/api/auth/organization/set-active", {
    data: { organizationId: "acct_demo" },
    headers: { origin: new URL(page.url()).origin },
  });

  if (!response.ok()) {
    throw new Error(`set-active failed with ${response.status()}: ${await response.text()}`);
  }
}

export async function enterDemoWorkspace(page: Page): Promise<E2EPerson> {
  const person = await signUp(page);
  await joinDemoAccount(person.email);
  await setActiveDemoAccount(page);
  return person;
}
