import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, it } from "vitest";

import { assignBlockIds, BlockIdentity } from "./BlockIdentity";

import { MediaImage } from "@/src/ui/doc/media-image";

const schema = getSchema([StarterKit.configure({ undoRedo: false }), BlockIdentity, MediaImage]);

type BlockJson = { type: string; attrs?: Record<string, unknown>; content?: unknown[] };

function paragraph(text: string, blockId?: string): BlockJson {
  return {
    type: "paragraph",
    attrs: blockId === undefined ? {} : { blockId },
    content: [{ type: "text", text }],
  };
}

function stateOf(blocks: BlockJson[]): EditorState {
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON({ type: "doc", content: blocks }),
  });
}

function blockIds(state: EditorState): unknown[] {
  const ids: unknown[] = [];
  state.doc.forEach((node) => void ids.push(node.attrs.blockId));

  return ids;
}

describe("block identity in the editor", () => {
  it("gives an id to every block that a change created without one", () => {
    const state = stateOf([paragraph("One"), paragraph("Two")]);
    const transaction = assignBlockIds(state);

    if (transaction === null) throw new Error("expected ids to be assigned");

    const next = state.applyTransaction(transaction).state;
    const ids = blockIds(next);

    expect(ids).toHaveLength(2);
    for (const id of ids) expect(id).toMatch(/^block_/);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("leaves a document whose blocks all carry an id alone", () => {
    const state = stateOf([paragraph("One", "block-one"), paragraph("Two", "block-two")]);

    expect(assignBlockIds(state)).toBeNull();
  });

  it("gives a second block a new id when two share one", () => {
    const state = stateOf([paragraph("One", "block-one"), paragraph("Two", "block-one")]);
    const transaction = assignBlockIds(state);

    if (transaction === null) throw new Error("expected the shared id to be replaced");

    const next = state.applyTransaction(transaction).state;
    const ids = blockIds(next);

    expect(ids[0]).toBe("block-one");
    expect(ids[1]).not.toBe("block-one");
  });
});
