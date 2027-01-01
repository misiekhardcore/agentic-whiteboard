import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";

import { DOC_BLOCKS_FIELD } from "./doc-blocks";
import { createDocChangeTracker } from "./doc-changes";
import type { DocChangeTracker } from "./doc-changes";

const trackers: DocChangeTracker[] = [];

afterEach(() => {
  for (const tracker of trackers.splice(0)) tracker.dispose();
});

function tracker(): DocChangeTracker {
  const created = createDocChangeTracker();
  trackers.push(created);
  return created;
}

function connection(userId: string, organizationId = "org-1") {
  return { source: "connection", connection: { context: { userId, organizationId } } };
}

function insertBlock(document: Y.Doc, id: string, text: string, origin: unknown): void {
  document.transact(() => {
    const element = new Y.XmlElement("paragraph");
    element.setAttribute("blockId", id);
    const value = new Y.XmlText();
    value.insert(0, text);
    element.insert(0, [value]);
    document.getXmlFragment(DOC_BLOCKS_FIELD).push([element]);
  }, origin);
}

function removeBlock(document: Y.Doc, id: string, origin: unknown): void {
  document.transact(() => {
    const fragment = document.getXmlFragment(DOC_BLOCKS_FIELD);
    const index = fragment
      .toArray()
      .findIndex((node) => node instanceof Y.XmlElement && node.getAttribute("blockId") === id);
    if (index >= 0) fragment.delete(index, 1);
  }, origin);
}

function editText(document: Y.Doc, id: string, text: string, origin: unknown): void {
  document.transact(() => {
    const fragment = document.getXmlFragment(DOC_BLOCKS_FIELD);
    const element = fragment
      .toArray()
      .find(
        (node): node is Y.XmlElement =>
          node instanceof Y.XmlElement && node.getAttribute("blockId") === id,
      );
    if (element === undefined) return;
    element.delete(0, element.length);
    const value = new Y.XmlText();
    value.insert(0, text);
    element.insert(0, [value]);
  }, origin);
}

describe("the document change tracker", () => {
  it("turns a burst of typing by one person into one change", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    insertBlock(document, "block-a", "One", connection("user-ada"));
    editText(document, "block-a", "One two", connection("user-ada"));
    insertBlock(document, "block-b", "Two", connection("user-ada"));

    const flushed = changes.flush("doc-1", "DOC_EDITED");

    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toMatchObject({
      actorUserId: "user-ada",
      organizationId: "org-1",
      kind: "DOC_EDITED",
      summary: { added: 2, modified: 0, removed: 0, totalIds: 2 },
    });
    expect(changes.flush("doc-1", "DOC_EDITED")).toEqual([]);
  });

  it("writes one change per actor in one window", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    insertBlock(document, "block-a", "One", connection("user-ada"));
    insertBlock(document, "block-b", "Two", connection("user-grace"));

    const flushed = changes.flush("doc-1", "DOC_EDITED");

    expect(flushed.map((entry) => entry.actorUserId).sort()).toEqual(["user-ada", "user-grace"]);
  });

  it("writes nothing for a connection that names no organization", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    insertBlock(document, "block-a", "No organization", {
      source: "connection",
      connection: { context: { userId: "user-ada", organizationId: "" } },
    });

    expect(changes.flush("doc-1", "DOC_EDITED")).toEqual([]);
  });

  it("writes nothing for a block inserted and removed again", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    insertBlock(document, "block-a", "Temporary", connection("user-ada"));
    removeBlock(document, "block-a", connection("user-ada"));

    expect(changes.flush("doc-1", "DOC_EDITED")).toEqual([]);
  });

  it("ignores the room's own revision write, an apply batch and a revoke", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    insertBlock(document, "block-a", "Server text", "apply:user:user-1");
    document.transact(() => {
      document.getMap("meta").set("revision", 4);
    }, "revision");
    document.transact(() => {
      document.getMap("meta").set("revoked", true);
    }, "revoke");

    expect(changes.flush("doc-1", "DOC_EDITED")).toEqual([]);
  });

  it("keeps at most fifty ids and states the full total", () => {
    const changes = tracker();
    const document = new Y.Doc();
    changes.watch("doc-1", document);

    for (let index = 0; index < 60; index += 1) {
      insertBlock(document, `block-${index}`, `Text ${index}`, connection("user-ada"));
    }

    const [entry] = changes.flush("doc-1", "DOC_EDITED");

    expect(entry?.summary.ids).toHaveLength(50);
    expect(entry?.summary.totalIds).toBe(60);
    expect(entry?.summary.added).toBe(60);
  });
});
