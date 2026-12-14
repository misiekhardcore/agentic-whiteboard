import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";
import { signEs256, type Jwk } from "@v2/config/stack";

import { joinFrame, socketUrl } from "../src/ui/changes/realtime-protocol";

import { enterDemoWorkspace, queryDb, signUpAndVerifyInDatabase } from "./support";

test.describe("live changes over a real stack", () => {
  test.skip(
    process.env.E2E_REALTIME !== "1",
    "run with `pnpm test:e2e:realtime` against the stack",
  );

  test("the token route answers this session's topics, and nothing unsigned-in", async ({
    page,
    request,
  }) => {
    const person = await signUpAndVerifyInDatabase(page);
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
    expect(body.topics).toEqual([`app:user:${userId}`]);

    const signedOut = await request.get("/api/realtime/token");
    expect(signedOut.status()).toBe(401);
  });

  test("a second tab that never gained focus re-reads the index from the personal topic", async ({
    page,
  }) => {
    await signUpAndVerifyInDatabase(page);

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

  test("a tab that did not act sees a member change on the account topic", async ({ page }) => {
    await signUpAndVerifyInDatabase(page);
    await page.goto("/dashboard/organization");
    await page.getByLabel("Organization name").fill("Realtime Studio");
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(page.getByRole("heading", { name: "Realtime Studio" })).toBeVisible();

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

  test("the policy refuses another account's topic, and an expired token loses it", async ({
    page,
    browser,
  }) => {
    const owner = await enterDemoWorkspace(page);

    const outsiderContext = await browser.newContext();
    const outsiderPage = await outsiderContext.newPage();

    try {
      const outsider = await signUpAndVerifyInDatabase(outsiderPage, "Outside Person");
      const rows = await queryDb<{ id: string; email: string }>(
        `select id, email from "user" where email = any($1::text[])`,
        [[owner.email, outsider.email]],
      );
      const ownerId = rows.find((row) => row.email === owner.email)?.id;
      const outsiderId = rows.find((row) => row.email === outsider.email)?.id;
      if (ownerId === undefined || outsiderId === undefined) {
        throw new Error("the people's rows were not written.");
      }

      const privateJwk = JSON.parse(process.env.SUPABASE_JWT_PRIVATE_KEY ?? "") as Jwk;

      expect(await joinStatus("app:org:acct_demo", token(privateJwk, ownerId, 60))).toBe("ok");
      expect(await joinStatus("app:org:acct_demo", token(privateJwk, outsiderId, 60))).toBe(
        "error",
      );
      expect(await joinStatus(`app:user:${outsiderId}`, token(privateJwk, outsiderId, -60))).toBe(
        "error",
      );
    } finally {
      await outsiderContext.close();
    }
  });
});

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
