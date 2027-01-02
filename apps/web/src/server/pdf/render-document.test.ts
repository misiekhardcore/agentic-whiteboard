import type { DocProjection } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { inspectPdf, pdfBytes, pngBytes } from "./pdf-test-helpers";
import { renderDocumentPdf } from "./render-document";

const richDocument: DocProjection = {
  blocks: [],
  document: [
    {
      type: "heading",
      attrs: { blockId: "b1", level: 1 },
      content: [{ type: "text", text: "Launch plan" }],
    },
    {
      type: "heading",
      attrs: { blockId: "b2", level: 2 },
      content: [{ type: "text", text: "Approach" }],
    },
    {
      type: "paragraph",
      attrs: { blockId: "b3" },
      content: [
        { type: "text", text: "Plain intro " },
        { type: "text", text: "bold", marks: [{ type: "bold", attrs: {} }] },
        { type: "text", text: " and " },
        { type: "text", text: "italic", marks: [{ type: "italic", attrs: {} }] },
      ],
    },
    {
      type: "bulletList",
      attrs: { blockId: "b4" },
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "First bullet" }] }],
        },
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Second bullet" }] }],
        },
      ],
    },
    {
      type: "orderedList",
      attrs: { blockId: "b5", start: 2 },
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Second step" }] }],
        },
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Third step" }] }],
        },
      ],
    },
    {
      type: "table",
      attrs: { blockId: "b6" },
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableHeader",
              attrs: { colspan: 1, rowspan: 1 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Milestone" }] }],
            },
            {
              type: "tableHeader",
              attrs: { colspan: 1, rowspan: 1 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Owner" }] }],
            },
          ],
        },
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Launch" }] }],
            },
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1 },
              content: [{ type: "paragraph", content: [{ type: "text", text: "Ada" }] }],
            },
          ],
        },
      ],
    },
    {
      type: "codeBlock",
      attrs: { blockId: "b7", language: "ts" },
      content: [{ type: "text", text: "const total = 42;" }],
    },
    {
      type: "mediaImage",
      attrs: { blockId: "b8", mediaId: "media-1", alt: "Chart", state: "ready" },
    },
    {
      type: "paragraph",
      attrs: { blockId: "b9" },
      content: [{ type: "text", text: "After image" }],
    },
  ],
};

function orderedIndex(text: string, parts: readonly string[]): number[] {
  const indices: number[] = [];
  let cursor = 0;
  for (const part of parts) {
    const index = text.indexOf(part, cursor);
    indices.push(index);
    if (index >= 0) cursor = index + part.length;
  }
  return indices;
}

describe("the document PDF renderer", () => {
  it("writes the title and every block kind in reading order", async () => {
    const bytes = await pdfBytes(
      renderDocumentPdf({
        title: "Product brief",
        organizationName: "Acme",
        archived: false,
        document: richDocument,
        loadImage: () => Promise.resolve({ bytes: pngBytes(), contentType: "image/png" }),
      }),
    );
    const inspected = await inspectPdf(bytes);
    const text = inspected.pageTexts.join(" ").replace(/\s+/g, " ");

    expect(inspected.pages).toBeGreaterThanOrEqual(1);
    expect(inspected.hasImage).toBe(true);

    expect(inspected.info).toMatchObject({
      Title: "Product brief",
      Author: "Acme",
      Creator: "WorkspAIce",
      Producer: "WorkspAIce",
    });

    const order = orderedIndex(text, [
      "Product brief",
      "Launch plan",
      "Approach",
      "Plain intro",
      "First bullet",
      "Second bullet",
      "2. Second step",
      "3. Third step",
      "Milestone",
      "Owner",
      "Launch",
      "Ada",
      "const total = 42;",
      "After image",
    ]);

    for (const [position, index] of order.entries()) {
      expect(
        index,
        `part ${position} is missing or out of order in: ${text}`,
      ).toBeGreaterThanOrEqual(0);
      if (position > 0) {
        const previous = order[position - 1];
        expect(index, `part ${position} must follow part ${position - 1}`).toBeGreaterThan(
          previous ?? -1,
        );
      }
    }
  });

  it("names the archived state in the file", async () => {
    const bytes = await pdfBytes(
      renderDocumentPdf({
        title: "Old plan",
        organizationName: "Acme",
        archived: true,
        document: { blocks: [], document: [] },
        loadImage: () => Promise.resolve(null),
      }),
    );
    const inspected = await inspectPdf(bytes);

    expect(inspected.pageTexts.join(" ")).toContain("Archived");
  });

  it("renders the same page content for unchanged input", async () => {
    const input = {
      title: "Product brief",
      organizationName: "Acme",
      archived: false,
      document: richDocument,
      loadImage: () => Promise.resolve({ bytes: pngBytes(), contentType: "image/png" }),
    };

    const first = await inspectPdf(await pdfBytes(renderDocumentPdf(input)));
    const second = await inspectPdf(await pdfBytes(renderDocumentPdf(input)));

    expect(second.pages).toBe(first.pages);
    expect(second.pageTexts).toEqual(first.pageTexts);
    expect(second.operatorCounts).toEqual(first.operatorCounts);
  });

  it("falls back to the flat blocks when the snapshot has no rich document", async () => {
    const bytes = await pdfBytes(
      renderDocumentPdf({
        title: "Legacy brief",
        organizationName: "Acme",
        archived: false,
        document: {
          blocks: [
            {
              id: "b1",
              kind: "heading",
              level: 2,
              text: "Legacy heading",
              updatedBy: null,
              mediaId: null,
            },
            {
              id: "b2",
              kind: "paragraph",
              level: null,
              text: "Legacy body",
              updatedBy: null,
              mediaId: null,
            },
          ],
        },
        loadImage: () => Promise.resolve(null),
      }),
    );
    const text = (await inspectPdf(bytes)).pageTexts.join(" ");

    expect(text).toContain("Legacy heading");
    expect(text).toContain("Legacy body");
  });

  it("streams a long document without holding the whole file in the response", async () => {
    const paragraphs = Array.from({ length: 4000 }, (_, index) => ({
      type: "paragraph" as const,
      attrs: { blockId: `b${index}` },
      content: [
        {
          type: "text" as const,
          text: `Paragraph ${index + 1} of the long document that wraps across several lines to make the page count grow steadily with real content.`,
        },
      ],
    }));

    const stream = renderDocumentPdf({
      title: "Long brief",
      organizationName: "Acme",
      archived: false,
      document: { blocks: [], document: paragraphs },
      loadImage: () => Promise.resolve(null),
    });
    const reader = stream.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(first.value?.byteLength ?? 0).toBeGreaterThan(0);

    const chunks: Uint8Array[] = [first.value ?? new Uint8Array()];
    let next = await reader.read();
    while (!next.done) {
      if (next.value !== undefined) chunks.push(next.value);
      next = await reader.read();
    }

    const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    const inspected = await inspectPdf(merged);
    expect(inspected.pages).toBeGreaterThanOrEqual(200);
  }, 15000);
});
