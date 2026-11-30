import { expect, test, type Page } from "@playwright/test";

/**
 * Criterion 6 of #97: the landing page is operable by keyboard alone.
 *
 * The page renders no pointer-only control, so the check walks the real tab
 * order in a browser: every tabbable control is reached exactly once, in
 * document order, with a visible focus indicator, and focus then leaves the
 * page (no trap). The plan tabs are driven with the arrow keys to prove the
 * controls are not pointer-only.
 *
 * Next's development overlay is a `<nextjs-portal>` element that appears in
 * `pnpm dev` and takes focus on its own; it is not part of the page and a
 * production build has no such element, so the walk skips it.
 */

// The page's controls, plus the tab panel Radix makes focusable. Group wrappers
// (`role="radiogroup"`, `role="tablist"`) carry a tab index for assistive tech
// but are not tab stops, so they are not audited as controls.
const PAGE_CONTROLS =
  'a[href], button, input, select, textarea, [role="tab"], [role="radio"], [role="tabpanel"]';

type Focused = {
  order: number;
  name: string;
  focusVisible: boolean;
  indicator: boolean;
  inDevOverlay: boolean;
  repeat: boolean;
};

/** What the keyboard last focused, and whether that focus is visible. */
async function focused(page: Page): Promise<Focused | null> {
  return page.evaluate((selector) => {
    const element = document.activeElement as HTMLElement | null;
    if (element === null || element === document.body || element === document.documentElement) {
      return null;
    }

    const style = getComputedStyle(element);
    const outline = style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
    const shadow = Array.from(style.boxShadow.matchAll(/rgba?\(([^)]+)\)/g)).some((match) => {
      const parts = (match[1] ?? "").split(/[,\s/]+/).filter(Boolean);

      return parts.length < 4 || Number(parts[3]) > 0;
    });
    const order = Array.from(document.querySelectorAll(selector)).indexOf(element);
    const repeat = element.hasAttribute("data-a11y-visited");

    element.setAttribute("data-a11y-visited", "");

    return {
      order,
      name: (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40),
      focusVisible: element.matches(":focus-visible"),
      indicator: outline || shadow,
      inDevOverlay: element.closest("nextjs-portal") !== null,
      repeat,
    };
  }, PAGE_CONTROLS);
}

/** Walks the tab order, asserting each step; returns the visited document orders. */
async function walkTabOrder(page: Page): Promise<number[]> {
  const visited: number[] = [];

  for (let step = 0; step <= 100; step += 1) {
    await page.keyboard.press("Tab");
    const next = await focused(page);
    if (next === null) break;
    if (next.inDevOverlay) continue;

    expect(next.focusVisible, `focus is not keyboard-visible on "${next.name}"`).toBe(true);
    expect(next.indicator, `"${next.name}" has no visible focus indicator`).toBe(true);
    expect(next.repeat, `"${next.name}" took keyboard focus twice`).toBe(false);

    const previous = visited.at(-1);
    if (previous !== undefined) {
      expect(
        next.order,
        `"${next.name}" comes before the control focused before it`,
      ).toBeGreaterThan(previous);
    }

    visited.push(next.order);
  }

  return visited;
}

for (const theme of ["light", "dark"] as const) {
  test(`every control is reachable in order with a visible focus ring (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => window.localStorage.setItem("theme", value), theme);
    await page.goto("/");
    await page.getByRole("tab", { name: "Personal" }).waitFor();

    const visited = await walkTabOrder(page);

    expect(visited.length, "the walk reached too few controls").toBeGreaterThan(10);

    // Every control the finished page offers was reached exactly once.
    const missed = await page.evaluate((selector) => {
      return Array.from(document.querySelectorAll<HTMLElement>(selector))
        .filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.closest("nextjs-portal") &&
            !element.hasAttribute("disabled") &&
            element.getAttribute("aria-hidden") !== "true" &&
            element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }),
        )
        .filter((element) => !element.hasAttribute("data-a11y-visited"))
        .map((element) =>
          (element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40),
        );
    }, PAGE_CONTROLS);

    expect(missed, "these controls never received keyboard focus").toEqual([]);

    // The same controls backwards, in the reverse order: nothing traps focus in
    // one direction only.
    const backwards: number[] = [];
    for (let attempt = 0; attempt < visited.length * 2 + 5; attempt += 1) {
      await page.keyboard.press("Shift+Tab");
      const previous = await focused(page);
      if (previous === null || previous.inDevOverlay) continue;

      backwards.push(previous.order);
      if (backwards.length === visited.length) break;
    }

    expect(backwards, "Shift+Tab does not retrace the tab order").toEqual([...visited].reverse());
  });
}

test("the plan tabs change plan with the keyboard, not the pointer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Personal" }).waitFor();

  // Reach the selected tab with the keyboard alone.
  for (let step = 0; step < 30; step += 1) {
    await page.keyboard.press("Tab");
    const current = await focused(page);
    if (current?.name === "Personal") break;
  }

  await expect(page.getByRole("tab", { name: "Personal" })).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Team" })).toBeFocused();
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: "Choose Team" })).toBeVisible();

  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Personal" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("link", { name: "Choose Pro" })).toBeVisible();
});

test("the page's images declare the space they take", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("heading", { level: 1 }).waitFor();

  const unsized = await page.evaluate(() =>
    Array.from(document.querySelectorAll("img"))
      .filter((image) => !image.hasAttribute("width") || !image.hasAttribute("height"))
      .map((image) => image.getAttribute("src") ?? "(no src)"),
  );

  expect(unsized, "an image without width and height shifts the page").toEqual([]);
});
