import { HELP_PAGE_SLUGS } from "@v2/capabilities";
import { readHelpPages } from "@v2/help-docs";
import { describe, expect, it } from "vitest";

import { chunkHelpPages, tokenEstimate } from "./corpus";

const EXPECTED_SLUGS = [
  "getting-started",
  "workspaces-and-kanban",
  "documents-and-rooms",
  "canvases-and-rooms",
  "the-agent",
  "plans-and-billing",
  "organizations-members-roles",
  "credits",
  "failures",
  "keyboard-shortcuts",
  "security",
];

describe("the help corpus", () => {
  it("lists eleven pages, each with title, summary and tags in frontmatter", async () => {
    const pages = await readHelpPages();

    expect(HELP_PAGE_SLUGS).toEqual(EXPECTED_SLUGS);
    expect(pages.map((page) => page.slug)).toEqual(EXPECTED_SLUGS);

    for (const page of pages) {
      expect(page.title.length, page.slug).toBeGreaterThan(0);
      expect(page.summary.length, page.slug).toBeGreaterThan(0);
      expect(page.tags.length, page.slug).toBeGreaterThan(0);
      expect(page.body).not.toContain("title:");
    }
  });

  it("splits every page into chunks that cite a page url and anchor", async () => {
    const chunks = await chunkHelpPages(await readHelpPages());

    expect(chunks.length).toBeGreaterThan(EXPECTED_SLUGS.length);

    for (const chunk of chunks) {
      expect(chunk.url, chunk.anchor).toMatch(/^\/help\/[a-z0-9-]+#[a-z0-9-]+$/);
      expect(chunk.url, chunk.anchor).toContain(`#${chunk.anchor}`);
      expect(chunk.title.length).toBeGreaterThan(0);
      expect(chunk.content.trim().length).toBeGreaterThan(0);
      expect(chunk.anchor.length).toBeGreaterThan(0);
    }
  });

  it("keeps every chunk under the hard token cap and never ends mid-sentence", async () => {
    const chunks = await chunkHelpPages(await readHelpPages());

    for (const chunk of chunks) {
      expect(tokenEstimate(chunk.content), chunk.url).toBeLessThanOrEqual(512);
      expect(chunk.content.trim(), chunk.url).toMatch(/[.!?:;)\]]$/);
    }
  });

  it("gives a wrapped section one anchor per window and repeats the last paragraph", async () => {
    const paragraphs = Array.from(
      { length: 24 },
      (_, index) =>
        `Paragraph ${index + 1} explains one part of the reserve rule and its settlement in plain words.`,
    );
    const page = {
      slug: "wrapping",
      title: "Wrapping",
      summary: "A long section.",
      tags: ["test"],
      body: `## A long section\n\n${paragraphs.join("\n\n")}`,
    };

    const chunks = await chunkHelpPages([page]);

    expect(chunks.length).toBeGreaterThan(1);
    expect(new Set(chunks.map((chunk) => chunk.anchor)).size).toBe(chunks.length);

    const [firstChunk, secondChunk] = chunks;
    if (firstChunk === undefined || secondChunk === undefined) {
      throw new Error("The page chunked into fewer pieces than the test needs.");
    }

    expect(firstChunk.anchor).toBe("a-long-section");
    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.url).toBe(`/help/wrapping#${chunk.anchor}`);
      expect(chunk.anchor).toMatch(index === 0 ? /^a-long-section$/ : /^a-long-section-\d+$/);
    }
    const firstLastParagraph = firstChunk.content.split("\n\n").at(-1) ?? "";
    expect(secondChunk.content).toContain(firstLastParagraph);
  });

  it("gives a chunk without a url nowhere to go", async () => {
    const page = {
      slug: "empty-heading",
      title: "Empty heading",
      summary: "A heading with no body.",
      tags: ["test"],
      body: "## Only a heading\n",
    };

    const chunks = await chunkHelpPages([page]);

    expect(chunks).toEqual([]);
  });
});
