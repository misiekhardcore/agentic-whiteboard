import { BLOCK_ID_PATTERN } from "@v2/contracts";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import {
  applyDocOps,
  createBlockElement,
  DOC_BLOCKS_FIELD,
  ensureBlockIds,
  projectDocContent,
} from "./doc-blocks";

function legacyDoc(text: string): Y.Doc {
  const document = new Y.Doc();
  const element = new Y.XmlElement("paragraph");
  const content = new Y.XmlText();
  content.insert(0, text);
  element.insert(0, [content]);
  document.getXmlFragment(DOC_BLOCKS_FIELD).push([element]);

  return document;
}

describe("block identity", () => {
  it("assigns one stable id to a block that predates explicit ids", () => {
    const document = legacyDoc("Existing text");

    expect(() => projectDocContent(document)).toThrow(/blockId/);
    expect(ensureBlockIds(document)).toBe(true);

    const first = projectDocContent(document).blocks[0];
    expect(first?.id).toMatch(BLOCK_ID_PATTERN);

    expect(ensureBlockIds(document)).toBe(false);
    expect(projectDocContent(document).blocks[0]?.id).toBe(first?.id);

    document.destroy();
  });

  it("projects a media id on every block and never reads one out of an address", () => {
    const document = new Y.Doc();
    const paragraph = createBlockElement(
      { id: "block_text", kind: "paragraph", level: null, text: "Caption" },
      null,
    );
    const media = new Y.XmlElement("mediaImage");
    media.setAttribute("blockId", "block_media");
    media.setAttribute("mediaId", "media-1");
    media.setAttribute("src", "/api/media/media-legacy");
    const legacyMedia = new Y.XmlElement("mediaImage");
    legacyMedia.setAttribute("blockId", "block_legacy");
    legacyMedia.setAttribute("src", "/api/media/media-legacy");
    document.getXmlFragment(DOC_BLOCKS_FIELD).push([paragraph, media, legacyMedia]);

    const blocks = projectDocContent(document).blocks;

    expect(blocks.map((block) => block.mediaId)).toEqual([null, "media-1", null]);
    document.destroy();
  });

  it("keeps the text node so a relative position survives a replace", () => {
    const document = new Y.Doc();
    const element = createBlockElement(
      { id: "block_a", kind: "paragraph", level: null, text: "The onboarding checklist." },
      null,
    );
    document.getXmlFragment(DOC_BLOCKS_FIELD).push([element]);
    const textNode = element.get(0);
    if (!(textNode instanceof Y.XmlText)) throw new Error("the block has no text node");
    const anchor = Y.createRelativePositionFromTypeIndex(textNode, 4, 0);

    applyDocOps(document, {
      actor: {
        type: "user",
        userId: "user_1",
        organizationId: "org_1",
        memberId: "member_1",
      },
      idempotencyKey: "op_1",
      ops: [
        {
          kind: "replace-block",
          payload: {
            blockId: "block_a",
            block: {
              id: "block_a",
              kind: "paragraph",
              level: null,
              text: "The onboarding checklist ships.",
            },
          },
        },
      ],
    });

    const resolved = Y.createAbsolutePositionFromRelativePosition(anchor, document);
    expect(resolved?.type).toBe(textNode);
    expect(projectDocContent(document).blocks[0]?.text).toBe("The onboarding checklist ships.");
    document.destroy();
  });
});
