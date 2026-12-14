import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import {
  enterDemoWorkspace,
  joinDemoAccount,
  queryDb,
  setActiveDemoAccount,
  signUpAndVerifyInDatabase,
} from "./support";

const DEMO_WORKSPACE = "ws_demo";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const png = (): Buffer => Buffer.from(PNG_BASE64, "base64");

async function openBoard(page: Page): Promise<void> {
  await page.goto(`/workspaces/${DEMO_WORKSPACE}`);
  await expect(page).toHaveURL(new RegExp(`/workspaces/${DEMO_WORKSPACE}$`));
  await expect(page.locator(".doc-body")).toBeVisible();
}

async function pasteImage(page: Page): Promise<string> {
  const upload = page.waitForResponse(
    (response) => response.url().includes("/api/media") && response.request().method() === "POST",
  );

  await page.evaluate((base64) => {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "screenshot.png", { type: "image/png" }));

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

async function saveDocument(page: Page): Promise<void> {
  const saved = page.waitForResponse(
    (response) => response.url().includes("/save") && response.request().method() === "POST",
  );

  await page.keyboard.press("Control+s");
  expect((await saved).status()).toBe(200);
}

test("pasting an image stores it, shows it to a second session and keeps it after a reload", async ({
  page,
  browser,
}) => {
  await enterDemoWorkspace(page);
  await openBoard(page);

  const body = page.locator(".doc-body");
  await body.click();

  const mediaId = await pasteImage(page);

  await expect(page).toHaveURL(new RegExp(`/workspaces/${DEMO_WORKSPACE}$`));

  const image = page.locator(`img[data-media-id="${mediaId}"]`);
  await expect(image).toBeVisible({ timeout: 30_000 });

  const address = await image.getAttribute("src");
  expect(address).toBe(`/api/media/${mediaId}`);

  const rows = await queryDb<{ account_id: string; content_type: string }>(
    "select account_id, content_type from media where id = $1",
    [mediaId],
  );
  expect(rows[0]).toMatchObject({ account_id: "acct_demo", content_type: "image/png" });

  await page.reload();
  await expect(page.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible({ timeout: 30_000 });

  const otherContext = await browser.newContext();

  try {
    const otherPage = await otherContext.newPage();
    const person = await signUpAndVerifyInDatabase(otherPage, "Media viewer");
    await joinDemoAccount(person.email);
    await setActiveDemoAccount(otherPage);

    await openBoard(otherPage);
    await expect(otherPage.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await otherContext.close();
  }

  const removed = await page.request.delete(`/api/media/${mediaId}`);
  expect(removed.status()).toBe(204);

  await page.reload();
  await expect(
    page
      .locator(`figure[data-media-id="${mediaId}"]`)
      .getByText("This image is no longer available."),
  ).toBeVisible({ timeout: 30_000 });
});

test("an image stays across a reload, leaves the document when removed, and becomes a placeholder when its media is deleted", async ({
  page,
}) => {
  await enterDemoWorkspace(page);
  await openBoard(page);

  await page.locator(".doc-body").click();
  const mediaId = await pasteImage(page);
  const image = page.locator(`img[data-media-id="${mediaId}"]`);
  await expect(image).toBeVisible({ timeout: 30_000 });

  await saveDocument(page);
  await page.reload();
  await expect(page.locator(`img[data-media-id="${mediaId}"]`)).toBeVisible({ timeout: 30_000 });

  await page.locator(`figure[data-media-id="${mediaId}"]`).click();
  await page.keyboard.press("Backspace");
  await expect(page.locator(`figure[data-media-id="${mediaId}"]`)).toHaveCount(0);

  await saveDocument(page);
  await page.reload();
  await expect(page.locator(`figure[data-media-id="${mediaId}"]`)).toHaveCount(0);

  await page.locator(".doc-body").click();
  const secondId = await pasteImage(page);
  await expect(page.locator(`img[data-media-id="${secondId}"]`)).toBeVisible({ timeout: 30_000 });

  const removed = await page.request.delete(`/api/media/${secondId}`);
  expect(removed.status()).toBe(204);

  await page.reload();
  await expect(
    page
      .locator(`figure[data-media-id="${secondId}"]`)
      .getByText("This image is no longer available."),
  ).toBeVisible({ timeout: 30_000 });
});

test("a stored image is served to its account only and its uploader removes it", async ({
  page,
  browser,
}) => {
  await enterDemoWorkspace(page);
  await openBoard(page);

  const created = await page.request.post("/api/media", {
    multipart: {
      workspaceId: DEMO_WORKSPACE,
      file: { name: "pixel.png", mimeType: "image/png", buffer: png() },
    },
  });

  const createdBody = await created.text();
  expect(created.status(), createdBody).toBe(201);
  const { id } = JSON.parse(createdBody) as { id: string };
  const address = `/api/media/${id}`;

  const opened = await page.request.get(address);
  expect(opened.status()).toBe(200);
  expect(opened.headers()["content-type"]).toBe("image/png");
  expect(Buffer.from(await opened.body()).equals(png())).toBe(true);

  const otherContext = await browser.newContext();

  try {
    const otherPage = await otherContext.newPage();
    await signUpAndVerifyInDatabase(otherPage, "Outside the account");

    expect((await otherPage.request.get(address)).status()).toBe(404);
    expect((await otherPage.request.delete(address)).status()).toBe(404);
  } finally {
    await otherContext.close();
  }

  const refused = await page.request.post("/api/media", {
    multipart: {
      workspaceId: DEMO_WORKSPACE,
      file: { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") },
    },
  });
  expect(refused.status()).toBe(415);

  const removed = await page.request.delete(address);
  expect(removed.status()).toBe(204);

  expect((await page.request.get(address)).status()).toBe(404);
});
