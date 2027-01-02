import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { defaultPlan, planById } from "@v2/capabilities";
import { readJwk, signEs256, type Jwk } from "@v2/config/stack";

import { joinFrame, socketUrl } from "../src/ui/changes/realtime-protocol";

import { deliverWebhook, E2E_PRICE_IDS, subscriptionUpdatedEvent } from "./billing-webhook";
import { enterDemoWorkspace, queryDb, signUp } from "./support";

test.describe("live changes over a real stack", () => {
  test("the token route answers this session's topics, and nothing unsigned-in", async ({
    page,
    request,
  }) => {
    const person = await signUp(page);
    const rows = await queryDb<{ id: string }>(`select id from "user" where email = $1`, [
      person.email,
    ]);
    const userId = rows[0]?.id;
    if (userId === undefined) throw new Error("the person's row was not written.");

    const response = await page.request.get("/api/realtime/token");
    expect(response.status()).toBe(200);

    const body = (await response.json()) as {
      url: string;
      key: string;
      token: string;
      topics: string[];
    };
    expect(body.url).toBe(process.env.NEXT_PUBLIC_SUPABASE_URL);
    expect(body.key).toBe(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
    expect(body.token.split(".")).toHaveLength(3);
    expect(body.topics).toEqual([`app:user:${userId}`, `app:org:${userId}`]);

    const signedOut = await request.get("/api/realtime/token");
    expect(signedOut.status()).toBe(401);
  });

  test("a second tab that never gained focus re-reads the index from the personal topic", async ({
    page,
  }) => {
    await signUp(page);

    const second = await page.context().newPage();
    await second.goto("/workspaces");
    await expect(second.getByRole("heading", { name: "No workspaces yet" })).toBeVisible();

    await page.getByRole("button", { name: "New workspace", exact: true }).click();
    await page.getByLabel("Workspace name").fill("Realtime check");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await page.waitForURL(/\/workspaces\/[^/]+$/);

    await expect(second.getByRole("heading", { name: "Realtime check" })).toBeVisible({
      timeout: 20_000,
    });
  });

  test("a tab that did not act sees a member change on the organization topic", async ({
    page,
  }) => {
    await signUp(page);
    await createOrganization(page, "Realtime Studio");

    const second = await page.context().newPage();
    await second.goto("/dashboard/organization");
    await expect(second.getByRole("heading", { name: "Realtime Studio" })).toBeVisible();

    const invitee = `realtime-${randomUUID()}@example.com`;
    await page.getByLabel("Email").fill(invitee);
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText(`Invitation sent to ${invitee}.`)).toBeVisible();

    await expect(second.locator("#main").getByText(invitee, { exact: true })).toBeVisible({
      timeout: 20_000,
    });
  });

  test("every signed-in page opens the realtime socket, and signed-out pages open none", async ({
    page,
    browser,
  }) => {
    await signUp(page);
    const tokenRequests = recordTokenRequests(page);

    for (const path of [
      "/dashboard",
      "/dashboard/billing",
      "/dashboard/settings",
      "/workspaces",
      "/help",
    ]) {
      tokenRequests.length = 0;
      await page.goto(path);
      await expect.poll(() => tokenRequests.length, { timeout: 20_000 }).toBeGreaterThan(0);
    }

    const visitorContext = await browser.newContext();
    try {
      const visitor = await visitorContext.newPage();
      const visitorTokens = recordTokenRequests(visitor);

      for (const path of ["/", "/sign-in", "/sign-up", "/help"]) {
        await visitor.goto(path);
        await visitor.waitForLoadState("networkidle");
      }
      await visitor.waitForTimeout(500);
      expect(visitorTokens).toEqual([]);
    } finally {
      await visitorContext.close();
    }
  });

  test("an invitation page opens the socket for a signed-in person and none for a visitor", async ({
    page,
    browser,
  }) => {
    await signUp(page);
    await createOrganization(page, `Invite Org ${randomUUID().slice(0, 8)}`);

    const invitee = `invite-${randomUUID()}@example.com`;
    await page.getByLabel("Email").fill(invitee);
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByText(`Invitation sent to ${invitee}.`)).toBeVisible();

    const invitations = await queryDb<{ id: string }>(
      `select id from invitation where lower(email) = lower($1) order by created_at desc limit 1`,
      [invitee],
    );
    const invitationId = invitations[0]?.id;
    if (invitationId === undefined) throw new Error("The invitation row was not written.");

    const signedInTokens = recordTokenRequests(page);
    await page.goto(`/invite/${invitationId}`);
    await expect.poll(() => signedInTokens.length, { timeout: 20_000 }).toBeGreaterThan(0);

    const visitorContext = await browser.newContext();
    try {
      const visitor = await visitorContext.newPage();
      const visitorTokens = recordTokenRequests(visitor);

      await visitor.goto(`/invite/${invitationId}`);
      await expect(visitor.getByRole("link", { name: "Sign in to accept" })).toBeVisible();
      await visitor.waitForLoadState("networkidle");
      await visitor.waitForTimeout(500);
      expect(visitorTokens).toEqual([]);
    } finally {
      await visitorContext.close();
    }
  });

  test("a workspace created in another tab reaches the dashboard and billing without a reload", async ({
    page,
  }) => {
    await signUp(page);

    const dashboard = await page.context().newPage();
    await dashboard.goto("/dashboard");
    await expect(
      dashboard.getByRole("heading", { name: "What are we planning today?" }),
    ).toBeVisible();

    const billing = await page.context().newPage();
    await billing.goto("/dashboard/billing");
    await expect(billing.locator("dd").filter({ hasText: "0 of 3" })).toBeVisible();

    await createWorkspace(page, "Live dashboard");

    await expect(
      dashboard.getByTestId("recent-workspaces").getByText("Live dashboard"),
    ).toBeVisible({ timeout: 20_000 });
    await expect(billing.locator("dd").filter({ hasText: "1 of 3" })).toBeVisible({
      timeout: 20_000,
    });
  });

  test("a rename and archive from another tab update the open workspace without a reload", async ({
    page,
  }) => {
    await signUp(page);
    await page.goto("/workspaces");
    await createWorkspace(page, "Realtime room");

    const second = await page.context().newPage();
    await second.goto(page.url());
    await expect(second.getByRole("heading", { name: "Realtime room" })).toBeVisible();

    await page.getByRole("button", { name: "Workspace actions" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    await page.getByLabel("Workspace name").fill("Realtime room renamed");
    await page.getByRole("button", { name: "Rename" }).click();
    await expect(page.getByRole("heading", { name: "Realtime room renamed" })).toBeVisible();
    await expect(second.getByRole("heading", { name: "Realtime room renamed" })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByRole("button", { name: "Workspace actions" }).click();
    await page.getByTestId("workspace-archive").click();
    await expect(
      page.getByRole("alert").filter({ hasText: "This workspace is archived" }),
    ).toBeVisible();
    await expect(
      second.getByRole("alert").filter({ hasText: "This workspace is archived" }),
    ).toBeVisible({ timeout: 20_000 });
  });

  test("a profile change in another tab reaches the settings page and header", async ({ page }) => {
    await signUp(page, "Ada Old");

    const second = await page.context().newPage();
    await second.goto("/dashboard/settings");
    await expect(second.getByRole("heading", { name: "Profile", level: 1 })).toBeVisible();

    await page.goto("/dashboard/settings");
    await page.getByLabel("Display name").fill("Ada New");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect(page.getByText("Profile saved.")).toBeVisible();

    await expect(second.getByLabel("Display name")).toHaveValue("Ada New", { timeout: 20_000 });
    await expect(second.getByRole("button", { name: "Organization menu" })).toContainText(
      "Ada New",
      { timeout: 20_000 },
    );
  });

  test("an organization rename in another tab reaches the header on any signed-in page", async ({
    page,
  }) => {
    await signUp(page);

    const original = `Header Org ${randomUUID().slice(0, 8)}`;
    await createOrganization(page, original);

    const second = await page.context().newPage();
    await second.goto("/workspaces");
    await expect(second.getByRole("heading", { name: "Workspaces", exact: true })).toBeVisible();

    const renamed = `${original} Renamed`;
    await page.getByLabel("Organization name").fill(renamed);
    await page.getByRole("button", { name: "Save organization" }).click();
    await expect(page.getByText("Organization saved.")).toBeVisible();

    await second.getByRole("button", { name: "Organization menu" }).click();
    await expect(second.getByRole("menuitem").filter({ hasText: renamed })).toBeVisible({
      timeout: 20_000,
    });
  });

  test("a plan upgrade refreshes the chat gate and meter in two tabs without a reload", async ({
    page,
  }) => {
    const person = await signUp(page, "Gina Gate");
    const rows = await queryDb<{ user_id: string; member_id: string }>(
      `select u.id as user_id, m.id as member_id
         from "user" u
         join member m on m.user_id = u.id and m.organization_id = u.id
        where u.email = $1`,
      [person.email],
    );
    const row = rows[0];
    if (row === undefined) throw new Error("No personal membership for the person.");

    const free = defaultPlan();
    const pro = planById("pro");
    if (pro === null) throw new Error("The pro plan is missing from the catalog");

    await queryDb(
      `insert into credit_usage (member_id, period_start, used, reserved)
         select $1, e.period_start, $2, 0
           from entitlement e
          where e.owner_type = 'person' and e.owner_id = $3
       on conflict (member_id, period_start)
         do update set used = excluded.used, reserved = excluded.reserved`,
      [row.member_id, free.creditsPerMonth, row.user_id],
    );

    await page.goto("/");
    await expect(page.getByTestId("credits-exhausted")).toBeVisible();
    await expect(page.getByLabel("Message the agent")).toHaveCount(0);

    const second = await page.context().newPage();
    await second.goto("/");
    await expect(second.getByTestId("credits-exhausted")).toBeVisible();

    await deliverWebhook(
      page,
      subscriptionUpdatedEvent({
        ownerType: "person",
        ownerId: row.user_id,
        priceId: E2E_PRICE_IDS.pro,
      }),
    );

    for (const tab of [page, second]) {
      await expect(tab.getByTestId("credits-exhausted")).toHaveCount(0, { timeout: 20_000 });
      await expect(tab.getByLabel("Message the agent")).toBeVisible();
      await expect(tab.getByRole("banner")).toContainText(pro.name);
      await expect(tab.getByRole("banner")).toContainText(
        `${free.creditsPerMonth}/${pro.creditsPerMonth}`,
      );
    }
  });

  test("the policy refuses another organization's topic, and an expired token loses it", async ({
    page,
    browser,
  }) => {
    const owner = await enterDemoWorkspace(page);

    const outsiderContext = await browser.newContext();
    const outsiderPage = await outsiderContext.newPage();

    try {
      const outsider = await signUp(outsiderPage, "Outside Person");
      const rows = await queryDb<{ id: string; email: string }>(
        `select id, email from "user" where email = any($1::text[])`,
        [[owner.email, outsider.email]],
      );
      const ownerId = rows.find((row) => row.email === owner.email)?.id;
      const outsiderId = rows.find((row) => row.email === outsider.email)?.id;
      if (ownerId === undefined || outsiderId === undefined) {
        throw new Error("the people's rows were not written.");
      }

      const privateJwk = readJwk(
        JSON.parse(process.env.SUPABASE_JWT_PRIVATE_KEY ?? ""),
        "SUPABASE_JWT_PRIVATE_KEY",
      );

      expect(await joinStatus("app:org:org_demo", token(privateJwk, ownerId, 60))).toBe("ok");
      expect(await joinStatus("app:org:org_demo", token(privateJwk, outsiderId, 60))).toBe("error");
      expect(await joinStatus(`app:user:${outsiderId}`, token(privateJwk, outsiderId, -60))).toBe(
        "error",
      );
    } finally {
      await outsiderContext.close();
    }
  });
});

function recordTokenRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/realtime/token") requests.push(request.url());
  });
  return requests;
}

async function createOrganization(page: Page, name: string): Promise<void> {
  await page.goto("/dashboard/organization");
  await page.getByLabel("Organization name").fill(name);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

async function createWorkspace(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "New workspace", exact: true }).click();
  await page.getByLabel("Workspace name").fill(name);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(/\/workspaces\/[^/]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

function token(privateJwk: Jwk, userId: string, ttlSeconds: number): string {
  return signEs256(
    {
      role: "authenticated",
      sub: userId,
      iat: Math.floor(Date.now() / 1000) - 60,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      iss: "supabase",
    },
    privateJwk,
  );
}

async function joinStatus(topic: string, accessToken: string): Promise<"ok" | "error"> {
  const url = socketUrl({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    key: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  });

  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error(`no join reply for ${topic}`));
    }, 10_000);

    socket.addEventListener("open", () => {
      socket.send(JSON.stringify(joinFrame({ topic, token: accessToken, ref: "join-check" })));
    });

    socket.addEventListener("message", (event) => {
      const frame = JSON.parse(String(event.data)) as {
        event?: string;
        ref?: string;
        payload?: { status?: string };
      };

      if (frame.event !== "phx_reply" || frame.ref !== "join-check") return;

      clearTimeout(timer);
      socket.close();
      resolve(frame.payload?.status === "ok" ? "ok" : "error");
    });

    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(`the socket to ${url} failed`));
    });
  });
}
