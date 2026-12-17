import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { DOC_BLOCKS_FIELD } from "./doc-blocks";
import { createDocChangeTracker } from "./doc-changes";

function connection(userId: string) {
  return { source: "connection", connection: { context: { userId, organizationId: "org-1" } } };
}

function typedUntitledBlock(document: Y.Doc, origin: unknown): Y.XmlElement {
  let element: Y.XmlElement | null = null;

  document.transact(() => {
    const created = new Y.XmlElement("paragraph");
    const text = new Y.XmlText();
    text.insert(0, "Typed");
    created.insert(0, [text]);
    document.getXmlFragment(DOC_BLOCKS_FIELD).push([created]);
    element = created;
  }, origin);

  if (element === null) throw new Error("expected a block");
  return element;
}

function nameBlock(element: Y.XmlElement, id: string, origin: unknown): void {
  const document = element.doc;
  if (document === null) throw new Error("expected the block to belong to a document");

  document.transact(() => {
    element.setAttribute("blockId", id);
  }, origin);
}

describe("a block that reaches the room before its id", () => {
  it("counts the block once, when the id arrives", () => {
    const changes = createDocChangeTracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    const block = typedUntitledBlock(document, connection("user-ada"));
    nameBlock(block, "block-late", connection("user-ada"));

    const flushed = changes.flush("doc-1", "DOC_EDITED");

    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toMatchObject({
      actorUserId: "user-ada",
      summary: { added: 1, modified: 0, removed: 0, totalIds: 1 },
    });
    expect(flushed[0]?.summary.ids).toEqual(["block-late"]);

    changes.dispose();
    document.destroy();
  });

  it("ignores a block whose id never arrives", () => {
    const changes = createDocChangeTracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    typedUntitledBlock(document, connection("user-ada"));

    expect(changes.flush("doc-1", "DOC_EDITED")).toEqual([]);

    changes.dispose();
    document.destroy();
  });
});
