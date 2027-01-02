import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

import { queryDb, signUp, toast } from "./support";

async function createWorkspace(page: Page, name: string): Promise<string> {
  await page.goto("/workspaces");
  await page.getByRole("button", { name: "New workspace", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Create a new workspace" });
  await dialog.getByLabel("Workspace name").fill(name);
  await dialog.getByRole("button", { name: "Create workspace" }).click();

  await page.waitForURL(/\/workspaces\/[^/]+$/);
  await expect(toast(page, `Created workspace “${name}”.`)).toBeVisible();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").at(-1);
  if (id === undefined || id.length === 0) throw new Error("The workspace URL has no id.");
  return id;
}

function boardCard(page: Page, name: string): Locator {
  return page.locator("li").filter({ has: page.getByRole("heading", { name, exact: true }) });
}

function column(page: Page, label: string): Locator {
  return page.locator(`section[aria-label="${label}"]`);
}

async function dragOnto(page: Page, source: Locator, target: Locator): Promise<void> {
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (from === null || to === null) throw new Error("the drag has no boxes to use");

  await page.mouse.move(from.x + from.width / 2, from.y + 24);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + 30, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + 40, { steps: 20 });
  await page.mouse.up();
}

async function cardNames(page: Page, label: string): Promise<string[]> {
  return column(page, label).locator("li h2").allTextContents();
}

test("a person creates workspaces, drags them between columns and the order survives a reload", async ({
  page,
}) => {
  await signUp(page, "Board person");

  await createWorkspace(page, "Board first");
  await createWorkspace(page, "Board second");

  await page.goto("/workspaces");
  await expect(
    column(page, "Planning").getByRole("heading", { name: "Board first" }),
  ).toBeVisible();
  await expect(
    column(page, "Planning").getByRole("heading", { name: "Board second" }),
  ).toBeVisible();

  await dragOnto(page, boardCard(page, "Board first"), column(page, "In progress"));

  await expect(
    column(page, "In progress").getByRole("heading", { name: "Board first" }),
  ).toBeVisible();
  await expect(column(page, "Planning").getByRole("heading", { name: "Board first" })).toHaveCount(
    0,
  );

  await page.reload();
  await expect(
    column(page, "In progress").getByRole("heading", { name: "Board first" }),
  ).toBeVisible();

  await createWorkspace(page, "Board third");
  await page.goto("/workspaces");
  await dragOnto(page, boardCard(page, "Board third"), column(page, "In progress"));
  await dragOnto(page, boardCard(page, "Board first"), column(page, "In progress"));
  await dragOnto(page, boardCard(page, "Board third"), boardCard(page, "Board first"));

  await expect
    .poll(async () => cardNames(page, "In progress"))
    .toEqual(["Board third", "Board first"]);
  await expect(page.getByTestId("workspace-board")).toHaveAttribute("data-busy", "false");

  await page.reload();
  await expect
    .poll(async () => cardNames(page, "In progress"))
    .toEqual(["Board third", "Board first"]);
  await expect(
    column(page, "Planning").getByRole("heading", { name: "Board second" }),
  ).toBeVisible();
});

test("a card dropped on another column stays there after a reload", async ({ page }) => {
  await signUp(page, "Drop person");
  await createWorkspace(page, "Drop alpha");
  await createWorkspace(page, "Drop beta");

  await page.goto("/workspaces");
  await expect(page.getByTestId("workspace-board")).toBeVisible();

  await dragOnto(page, boardCard(page, "Drop alpha"), column(page, "In progress"));
  await expect(page.getByTestId("workspace-board")).toHaveAttribute("data-busy", "false");
  await expect.poll(async () => cardNames(page, "In progress")).toContain("Drop alpha");

  await page.reload();
  await expect(page.getByTestId("workspace-board")).toBeVisible();
  expect(await cardNames(page, "In progress")).toContain("Drop alpha");

  await dragOnto(page, boardCard(page, "Drop alpha"), column(page, "Planning"));
  await expect(page.getByTestId("workspace-board")).toHaveAttribute("data-busy", "false");

  await page.reload();
  await expect(page.getByTestId("workspace-board")).toBeVisible();
  expect(await cardNames(page, "Planning")).toContain("Drop alpha");
});

test("a refused board move shows one error toast and no refusal card", async ({ page }) => {
  await signUp(page, "Refusal person");
  const workspaceId = await createWorkspace(page, "Refused card");

  await page.getByRole("link", { name: "← All workspaces" }).click();
  await page.waitForURL((url) => url.pathname === "/workspaces");
  await expect(
    column(page, "Planning").getByRole("heading", { name: "Refused card" }),
  ).toBeVisible();
  await queryDb("update workspace set archived_at = now() where id = $1", [workspaceId]);

  await dragOnto(page, boardCard(page, "Refused card"), column(page, "In progress"));

  const notifications = page.getByRole("region", { name: /Notifications/i });
  await expect(
    toast(
      page,
      "Could not move “Refused card”: This workspace is archived, so its card cannot move.",
    ),
  ).toBeVisible();
  await expect(page.getByText("The card did not move.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await expect(page.getByTestId("workspace-board")).toHaveAttribute("data-busy", "false");

  await dragOnto(page, boardCard(page, "Refused card"), column(page, "In progress"));
  await expect(notifications.getByText(/This workspace is archived/)).toHaveCount(1);
});

test("a person archives a card from the board, restores it from the archive page and deletes it", async ({
  page,
}) => {
  await signUp(page, "Archive person");
  await createWorkspace(page, "Archived flow");

  await page.goto("/workspaces");
  await boardCard(page, "Archived flow")
    .getByRole("button", { name: "Actions for Archived flow" })
    .click();
  await page.getByRole("menuitem", { name: "Archive" }).click();

  await expect(
    column(page, "Planning").getByRole("heading", { name: "Archived flow" }),
  ).toHaveCount(0);

  await page.goto("/workspaces/archive");
  const archived = boardCard(page, "Archived flow");
  await expect(archived).toBeVisible();

  await archived.getByRole("button", { name: "Actions for Archived flow" }).click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(boardCard(page, "Archived flow")).toHaveCount(0);

  await expect(async () => {
    await page.goto("/workspaces");
    await expect(
      column(page, "Planning").getByRole("heading", { name: "Archived flow" }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });

  await boardCard(page, "Archived flow")
    .getByRole("button", { name: "Actions for Archived flow" })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete workspace" }).click();

  await expect(
    column(page, "Planning").getByRole("heading", { name: "Archived flow" }),
  ).toHaveCount(0);
});
