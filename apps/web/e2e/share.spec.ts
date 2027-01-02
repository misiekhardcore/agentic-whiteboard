import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { createWorkspaceFromIndex, queryDb, signUp, toast, upgradePersonalToPro } from "./support";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const png = (): Buffer => Buffer.from(PNG_BASE64, "base64");

async function openShareDialog(page: Page) {
  await page.getByRole("button", { name: "Workspace actions" }).click();
  await page.getByRole("menuitem", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share workspace" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function shareToken(workspaceId: string): Promise<string> {
  const rows = await queryDb<{ token: string }>(
    "select token from workspace_share_link where workspace_id = $1",
    [workspaceId],
  );
  const token = rows[0]?.token;
  if (token === undefined) throw new Error("The workspace has no share link.");
  return token;
}

async function createPaidWorkspace(page: Page, name: string) {
  const person = await signUp(page, name);
  const membership = await upgradePersonalToPro(page, person.email);
  const workspaceId = await createWorkspaceFromIndex(page, name);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  return { person, workspaceId, ...membership };
}

async function pasteImage(page: Page): Promise<string> {
  const upload = page.waitForResponse(
    (response) => response.url().includes("/api/media") && response.request().method() === "POST",
  );

  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "shared.png", { type: "image/png" }));

    document
      .querySelector(".doc-body")
      ?.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
  }, PNG_BASE64);

  const created = await upload;
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

async function activityCount(workspaceId: string): Promise<number> {
  const rows = await queryDb<{ count: number }>(
    "select count(*)::int as count from workspace_activity where workspace_id = $1",
    [workspaceId],
  );
  return rows[0]?.count ?? 0;
}

async function settledActivityCount(workspaceId: string): Promise<number> {
  let count = await activityCount(workspaceId);

  for (let attempt = 0; attempt < 20; attempt += 1) {
    await sleep(500);
    const next = await activityCount(workspaceId);
    if (next === count) return next;
    count = next;
  }

  return count;
}

async function saveDocument(page: Page): Promise<void> {
  const saved = page.waitForResponse(
    (response) => response.url().includes("/save") && response.request().method() === "POST",
  );
  await page.keyboard.press("Control+s");
  expect((await saved).status()).toBe(200);
}

function roomClaims(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (payload === undefined) throw new Error("The room token has no payload.");
  return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
}

test("a Free plan refuses a share link; Pro creates and copies one, and it survives a rename", async ({
  page,
  browser,
}) => {
  const person = await signUp(page, "Faye Sharer");
  const workspaceId = await createWorkspaceFromIndex(page, "Share plan");
  await expect(page.getByRole("heading", { name: "Share plan", exact: true })).toBeVisible();

  let dialog = await openShareDialog(page);
  await expect(dialog).toContainText("Not shared");
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(toast(page, /Share links are not included in the Free plan/)).toBeVisible();
  await expect(toast(page, /\/dashboard\/billing/)).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(
    await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
      workspaceId,
    ]),
  ).toEqual([]);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await upgradePersonalToPro(page, person.email);
  await page.reload();
  dialog = await openShareDialog(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(toast(page, "Created a share link for “Share plan”.")).toBeVisible();
  await expect(dialog).toContainText(`Shared · created by ${person.name}`);
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog).toContainText("Copied");
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: () => Promise.reject(new Error("clipboard is blocked")),
    });
  });
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(
    toast(
      page,
      "The link for “Share plan” could not be copied. Copy it from the address bar instead.",
    ),
  ).toBeVisible();
  const token = await shareToken(workspaceId);

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Workspace actions" }).click();
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  await page.getByLabel("Workspace name").fill("Share plan renamed");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Share plan renamed", exact: true }),
  ).toBeVisible();

  const visitorContext = await browser.newContext();
  try {
    const visitor = await visitorContext.newPage();
    const response = await visitor.goto(`/share/${token}`);
    expect(response?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { name: "Share plan renamed" })).toBeVisible();
    await expect(visitor.getByTestId("shared-view-line")).toContainText("read-only");
  } finally {
    await visitorContext.close();
  }
});

test("a signed-out visitor reads the shared document and canvas read-only, and only its referenced image", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);

  const { person, workspaceId, userId, memberId } = await createPaidWorkspace(page, "Shared room");
  await expect(
    page.getByRole("region", { name: "Document" }).locator(".connection-status"),
  ).toHaveText("Live", { timeout: 30_000 });
  const editor = page.locator(".ProseMirror");
  await expect(editor).toHaveAttribute("contenteditable", "true");

  const stamp = `Shared story ${Date.now()}`;
  await editor.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(stamp);
  await expect(editor).toContainText(stamp);

  const mediaId = await pasteImage(page);
  const image = page.locator(`img[data-media-id="${mediaId}"]`);
  await expect(image).toBeVisible({ timeout: 30_000 });
  await saveDocument(page);

  const otherUpload = await page.request.post("/api/media", {
    multipart: {
      workspaceId,
      file: { name: "not-in-the-document.png", mimeType: "image/png", buffer: png() },
    },
  });
  expect(otherUpload.status()).toBe(201);
  const { id: unreferencedMediaId } = (await otherUpload.json()) as { id: string };

  const shapeId = `shape:e2e-share-${randomUUID().slice(0, 8)}`;
  const canvasUrl = process.env.CANVAS_SERVICE_INTERNAL_URL ?? "http://127.0.0.1:3104";
  const canvasSecret = process.env.CANVAS_SERVICE_SECRET ?? "development-only-canvas-secret";
  const applied = await fetch(`${canvasUrl}/apply/${encodeURIComponent(workspaceId)}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${canvasSecret}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      actor: { type: "agent", runId: `run-${shapeId}`, organizationId: userId, userId, memberId },
      idempotencyKey: `e2e-share-${randomUUID()}`,
      ops: [
        {
          kind: "create",
          payload: {
            shapes: [
              {
                type: "geo",
                id: shapeId,
                x: 80,
                y: 80,
                w: 240,
                h: 120,
                text: "Shared canvas shape",
              },
            ],
          },
        },
      ],
      mode: "server",
    }),
  });
  if (!applied.ok) {
    throw new Error(`The canvas refused the share setup shape: ${await applied.text()}`);
  }

  const dialog = await openShareDialog(page);
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog).toContainText(`Shared · created by ${person.name}`);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const token = await shareToken(workspaceId);
  const before = await settledActivityCount(workspaceId);

  const visitorContext = await browser.newContext();
  try {
    const visitor = await visitorContext.newPage();
    const response = await visitor.goto(`/share/${token}`);
    expect(response?.status()).toBe(200);

    await expect(visitor.getByRole("heading", { name: "Shared room", exact: true })).toBeVisible();
    await expect(visitor.getByTestId("shared-view-line")).toHaveText(
      "This is a shared view of a workspace and is read-only.",
    );
    await expect(visitor.getByTestId("chat-panel")).toHaveCount(0);
    await expect(visitor.getByRole("button", { name: "Workspace actions" })).toHaveCount(0);

    const sharedEditor = visitor.locator(".ProseMirror");
    await expect(sharedEditor).toBeVisible({ timeout: 30_000 });
    await expect(sharedEditor).toHaveAttribute("contenteditable", "false");
    await expect(sharedEditor).toContainText(stamp);
    await expect(
      visitor.getByRole("region", { name: "Document" }).locator(".connection-status"),
    ).toHaveText("Read-only — shared view");
    await expect(visitor.getByTestId("comments-mode-toggle")).toBeDisabled();
    const toolbar = visitor.getByRole("toolbar", { name: "Formatting" });
    await expect(toolbar).toHaveAttribute("aria-disabled", "true");
    await expect(toolbar.getByRole("button", { name: "Bold" })).toBeDisabled();
    await expect(visitor.getByTestId("add-comment")).toHaveCount(0);
    await expect(visitor.getByTestId("canvas-add-comment")).toHaveCount(0);

    const sharedImage = visitor.locator(`img[data-media-id="${mediaId}"]`);
    await expect(sharedImage).toBeVisible({ timeout: 30_000 });
    await expect(sharedImage).toHaveAttribute("src", `/api/share/${token}/media/${mediaId}`);
    await expect
      .poll(() =>
        sharedImage.evaluate((element) => {
          const image = element as HTMLImageElement;
          return image.complete && image.naturalWidth > 0;
        }),
      )
      .toBe(true);

    await expect(visitor.locator(".tl-container")).toBeVisible({ timeout: 60_000 });
    await expect(
      visitor.locator(".tlui-main-toolbar").getByTestId("canvas-comments-mode-toggle"),
    ).toBeDisabled();
    await expect(visitor.locator(`.tl-shape[data-shape-id="${shapeId}"]`)).toBeVisible({
      timeout: 30_000,
    });

    await sharedEditor.click({ force: true });
    await visitor.keyboard.type("not allowed");
    await expect(sharedEditor).toContainText(stamp);
    await expect(sharedEditor).not.toContainText("not allowed");

    const docTokenResponse = await visitor.request.get(`/api/share/${token}/doc/token`);
    expect(docTokenResponse.status()).toBe(200);
    const docToken = (await docTokenResponse.json()) as { token: string; readOnly: boolean };
    expect(docToken.readOnly).toBe(true);
    expect(roomClaims(docToken.token)).toMatchObject({ permission: "read", readOnly: true });

    const canvasTokenResponse = await visitor.request.get(`/api/share/${token}/canvas/token`);
    expect(canvasTokenResponse.status()).toBe(200);
    const canvasToken = (await canvasTokenResponse.json()) as {
      token: string;
      readOnly: boolean;
    };
    expect(canvasToken.readOnly).toBe(true);
    expect(roomClaims(canvasToken.token)).toMatchObject({ permission: "read", readOnly: true });

    expect(
      (await visitor.request.get(`/api/share/${token}/media/${unreferencedMediaId}`)).status(),
    ).toBe(404);

    for (const path of [
      `/api/media/${mediaId}`,
      `/api/doc/${workspaceId}/token`,
      `/api/workspaces/${workspaceId}/canvas/token`,
      "/api/realtime/token",
      "/api/agent/thread?threadId=missing",
    ]) {
      const refused = await visitor.request.get(path);
      expect(refused.status(), path).toBe(401);
    }
  } finally {
    await visitorContext.close();
  }

  expect(await activityCount(workspaceId)).toBe(before);
});

test("revoking a link closes a page that is already open and answers 404 on its endpoints", async ({
  page,
  browser,
}) => {
  const { person, workspaceId } = await createPaidWorkspace(page, "Revoke room");
  let dialog = await openShareDialog(page);
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(toast(page, "Created a share link for “Revoke room”.")).toBeVisible();
  await expect(dialog).toContainText(`Shared · created by ${person.name}`);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const token = await shareToken(workspaceId);

  const visitorContext = await browser.newContext();
  try {
    const visitor = await visitorContext.newPage();
    const opened = await visitor.goto(`/share/${token}`);
    expect(opened?.status()).toBe(200);
    await expect(visitor.getByRole("heading", { name: "Revoke room", exact: true })).toBeVisible();

    dialog = await openShareDialog(page);
    await expect(dialog).toContainText(`Shared · created by ${person.name}`);
    await dialog.getByRole("button", { name: "Revoke" }).click();
    await expect(toast(page, "Revoked the share link for “Revoke room”.")).toBeVisible();
    await expect(dialog).toContainText("Not shared");
    await expect(dialog.getByRole("button", { name: "Create link" })).toBeVisible();
    expect(
      await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
        workspaceId,
      ]),
    ).toEqual([]);

    const reloaded = await visitor.reload();
    expect(reloaded?.status()).toBe(404);

    for (const suffix of ["doc/token", "canvas/token", "media/missing"]) {
      const refused = await visitor.request.get(`/api/share/${token}/${suffix}`);
      expect(refused.status(), suffix).toBe(404);
    }
  } finally {
    await visitorContext.close();
  }
});

test("archiving removes the link, restoring leaves it gone, and deleting removes a new link", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  const { person, workspaceId } = await createPaidWorkspace(page, "Archive share room");
  let dialog = await openShareDialog(page);
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog).toContainText(`Shared · created by ${person.name}`);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const firstToken = await shareToken(workspaceId);

  const visitorContext = await browser.newContext();
  try {
    const visitor = await visitorContext.newPage();
    expect((await visitor.goto(`/share/${firstToken}`))?.status()).toBe(200);
    await expect(
      visitor.getByRole("heading", { name: "Archive share room", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Workspace actions" }).click();
    await page.getByTestId("workspace-archive").click();
    await expect(
      page.getByRole("alert").filter({ hasText: "This workspace is archived" }),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const rows = await queryDb<{ archivedAt: string | null }>(
          `select archived_at as "archivedAt" from workspace where id = $1`,
          [workspaceId],
        );
        return rows[0]?.archivedAt ?? null;
      })
      .not.toBeNull();
    expect(
      await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
        workspaceId,
      ]),
    ).toEqual([]);
    expect((await visitor.reload())?.status()).toBe(404);

    await page.getByRole("button", { name: "Workspace actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Share", exact: true })).toHaveCount(0);
    await page.getByTestId("workspace-archive").click();
    await expect(
      page.getByRole("alert").filter({ hasText: "This workspace is archived" }),
    ).toHaveCount(0);
    await expect
      .poll(async () => {
        const rows = await queryDb<{ archivedAt: string | null }>(
          `select archived_at as "archivedAt" from workspace where id = $1`,
          [workspaceId],
        );
        return rows[0]?.archivedAt ?? null;
      })
      .toBeNull();

    await page.reload();
    dialog = await openShareDialog(page);
    await expect(dialog).toContainText("Not shared");
    await expect(dialog.getByRole("button", { name: "Create link" })).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    expect((await visitor.goto(`/share/${firstToken}`))?.status()).toBe(404);

    dialog = await openShareDialog(page);
    await dialog.getByRole("button", { name: "Create link" }).click();
    await expect(dialog).toContainText(`Shared · created by ${person.name}`);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    const secondToken = await shareToken(workspaceId);
    expect(secondToken).not.toBe(firstToken);
    expect((await visitor.goto(`/share/${secondToken}`))?.status()).toBe(200);

    await page.getByRole("button", { name: "Workspace actions" }).click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await page.waitForURL((url) => url.pathname === "/workspaces");
    expect(await queryDb("select id from workspace where id = $1", [workspaceId])).toEqual([]);
    expect(
      await queryDb("select workspace_id from workspace_share_link where workspace_id = $1", [
        workspaceId,
      ]),
    ).toEqual([]);
    expect((await visitor.reload())?.status()).toBe(404);
  } finally {
    await visitorContext.close();
  }
});
