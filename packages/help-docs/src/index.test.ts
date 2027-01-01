import { describe, expect, it } from "vitest";

import { readHelpPage, readHelpPages } from "./index";

describe("the help pages on disk", () => {
  it("reads all eleven pages from docs/help at build time", async () => {
    const pages = await readHelpPages();

    expect(pages).toHaveLength(11);
    expect(pages.map((page) => page.slug)).toContain("credits");
    expect(pages.map((page) => page.slug)).toContain("keyboard-shortcuts");
    for (const page of pages) {
      expect(page.title.length).toBeGreaterThan(0);
      expect(page.summary.length).toBeGreaterThan(0);
      expect(page.tags.length).toBeGreaterThan(0);
      expect(page.body).toContain("\n## ");
    }
  });

  it("answers one known page and refuses an unknown slug", async () => {
    const credits = await readHelpPage("credits");

    expect(credits?.slug).toBe("credits");
    expect(credits?.title).toBe("Credits");
    expect(credits?.body).toMatch(/## /);
    expect(await readHelpPage("not-a-help-page")).toBeNull();
  });
});
