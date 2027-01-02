import type { DocNode } from "@v2/contracts";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { DOC_BLOCKS_FIELD, projectIdentifiedContent } from "./doc-blocks";

function text(content: string, attributes?: Record<string, unknown>): Y.XmlText {
  const value = new Y.XmlText();
  value.insert(0, content, attributes);
  return value;
}

type XmlAttrs = { [key: string]: string | number | boolean | null };
type RawNode = Y.XmlElement<XmlAttrs> | Y.XmlText;

function element(name: string, attrs: XmlAttrs, children: RawNode[] = []): RawNode {
  const node = new Y.XmlElement<XmlAttrs>(name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (children.length > 0) node.insert(0, children.map(asNode));
  return node;
}

function asNode(node: RawNode): Y.XmlElement | Y.XmlText {
  return node instanceof Y.XmlText ? node : (node as Y.XmlElement);
}

function push(fragment: Y.XmlFragment, nodes: RawNode[]): void {
  fragment.push(nodes.map(asNode));
}

function richDocument(): Y.Doc {
  const document = new Y.Doc();
  const fragment = document.getXmlFragment(DOC_BLOCKS_FIELD);

  push(fragment, [
    element("heading", { blockId: "b1", level: 2, updatedBy: null }, [text("Plan")]),
    element("paragraph", { blockId: "b2" }, [text("Bold and plain", { bold: {} })]),
    element("bulletList", { blockId: "b3" }, [
      element("listItem", {}, [element("paragraph", {}, [text("First point")])]),
      element("listItem", {}, [element("paragraph", {}, [text("Second point")])]),
    ]),
    element("orderedList", { blockId: "b4", start: 3 }, [
      element("listItem", {}, [element("paragraph", {}, [text("Third step")])]),
    ]),
    element("codeBlock", { blockId: "b5", language: "ts" }, [text("const x = 1;")]),
    element("table", { blockId: "b6" }, [
      element("tableRow", {}, [
        element("tableHeader", { colspan: 1, rowspan: 1 }, [
          element("paragraph", {}, [text("Milestone")]),
        ]),
        element("tableHeader", { colspan: 1, rowspan: 1 }, [
          element("paragraph", {}, [text("Owner")]),
        ]),
      ]),
      element("tableRow", {}, [
        element("tableCell", { colspan: 1, rowspan: 1 }, [
          element("paragraph", {}, [text("Launch")]),
        ]),
        element("tableCell", { colspan: 1, rowspan: 1 }, [element("paragraph", {}, [text("Ada")])]),
      ]),
    ]),
    element("mediaImage", {
      blockId: "b7",
      mediaId: "media-1",
      src: "/api/media/media-1",
      alt: "Chart",
      state: "ready",
      message: "",
      uploadId: null,
    }),
  ]);

  return document;
}

describe("the document projection's rich nodes", () => {
  it("keeps every top-level node in order with lists, code, tables and images intact", () => {
    const document = richDocument();

    const content = projectIdentifiedContent(document);

    expect(content.blocks.map((block) => block.kind)).toEqual([
      "heading",
      "paragraph",
      "bulletList",
      "orderedList",
      "codeBlock",
      "table",
      "mediaImage",
    ]);
    expect(content.document).toEqual([
      {
        type: "heading",
        attrs: { blockId: "b1", level: 2, updatedBy: null },
        content: [{ type: "text", text: "Plan" }],
      },
      {
        type: "paragraph",
        attrs: { blockId: "b2" },
        content: [{ type: "text", text: "Bold and plain", marks: [{ type: "bold", attrs: {} }] }],
      },
      {
        type: "bulletList",
        attrs: { blockId: "b3" },
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "First point" }] }],
          },
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Second point" }] }],
          },
        ],
      },
      {
        type: "orderedList",
        attrs: { blockId: "b4", start: 3 },
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Third step" }] }],
          },
        ],
      },
      {
        type: "codeBlock",
        attrs: { blockId: "b5", language: "ts" },
        content: [{ type: "text", text: "const x = 1;" }],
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
        type: "mediaImage",
        attrs: {
          blockId: "b7",
          mediaId: "media-1",
          src: "/api/media/media-1",
          alt: "Chart",
          state: "ready",
          message: "",
          uploadId: null,
        },
      },
    ] satisfies DocNode[]);

    document.destroy();
  });

  it("splits one paragraph's marked runs into ordered text nodes", () => {
    const document = new Y.Doc();
    const paragraph = element("paragraph", { blockId: "b1" }, [
      text("plain "),
      text("bold", { bold: {} }),
      text(" and "),
      text("italic", { italic: {} }),
    ]);
    push(document.getXmlFragment(DOC_BLOCKS_FIELD), [paragraph]);

    const content = projectIdentifiedContent(document);

    expect(content.document).toEqual([
      {
        type: "paragraph",
        attrs: { blockId: "b1" },
        content: [
          { type: "text", text: "plain " },
          { type: "text", text: "bold", marks: [{ type: "bold", attrs: {} }] },
          { type: "text", text: " and " },
          { type: "text", text: "italic", marks: [{ type: "italic", attrs: {} }] },
        ],
      },
    ]);

    document.destroy();
  });
});
