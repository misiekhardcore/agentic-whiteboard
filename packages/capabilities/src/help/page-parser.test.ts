import { describe, expect, it } from "vitest";

import { headingAnchor, parseHelpPage } from "./page-parser";

describe("a help page", () => {
  it("reads the frontmatter title, summary and tags", () => {
    const page = parseHelpPage(
      "getting-started",
      [
        "---",
        "title: Getting started",
        "summary: Start here.",
        "tags: onboarding, workspace",
        "---",
        "",
        "## First step",
        "",
        "Do the thing.",
        "",
      ].join("\n"),
    );

    expect(page).toEqual({
      slug: "getting-started",
      title: "Getting started",
      summary: "Start here.",
      tags: ["onboarding", "workspace"],
      body: "## First step\n\nDo the thing.\n",
    });
  });

  it("refuses a page that misses required frontmatter", () => {
    expect(() => parseHelpPage("broken", "## No frontmatter\n")).toThrow();
    expect(() =>
      parseHelpPage("broken", "---\ntitle: Only a title\n---\n\n## Heading\n"),
    ).toThrow();
  });

  it("turns a heading into a stable anchor", () => {
    expect(headingAnchor("Organizations, members and roles")).toBe(
      "organizations-members-and-roles",
    );
    expect(headingAnchor("  What the agent can’t do  ")).toBe("what-the-agent-cant-do");
  });
});
