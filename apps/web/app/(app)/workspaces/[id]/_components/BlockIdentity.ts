import { Extension } from "@tiptap/core";
import type { Attrs } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { EditorState, Transaction } from "@tiptap/pm/state";

const IDENTIFIED_BLOCKS = ["paragraph", "heading", "mediaImage"];

const BLOCK_IDENTITY_KEY = new PluginKey("blockIdentity");

function newBlockId(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `block_${random}`;
}

export function assignBlockIds(state: EditorState): Transaction | null {
  const seen = new Set<string>();
  const unnamed: { position: number; attrs: Attrs; blockId: string }[] = [];

  state.doc.forEach((node, offset) => {
    if (!IDENTIFIED_BLOCKS.includes(node.type.name)) return;

    const blockId: unknown = node.attrs.blockId;
    if (typeof blockId === "string" && blockId.length > 0 && !seen.has(blockId)) {
      seen.add(blockId);
      return;
    }

    const assigned = newBlockId();
    seen.add(assigned);
    unnamed.push({ position: offset, attrs: node.attrs, blockId: assigned });
  });

  if (unnamed.length === 0) return null;

  const transaction = state.tr;
  for (const entry of unnamed) {
    transaction.setNodeMarkup(entry.position, undefined, {
      ...entry.attrs,
      blockId: entry.blockId,
    });
  }
  transaction.setMeta("addToHistory", false);

  return transaction;
}

export const BlockIdentity = Extension.create({
  name: "blockIdentity",

  onCreate() {
    const transaction = assignBlockIds(this.editor.state);

    if (transaction !== null) this.editor.view.dispatch(transaction);
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: BLOCK_IDENTITY_KEY,
        appendTransaction: (_transactions, _oldState, state) => assignBlockIds(state),
      }),
    ];
  },

  addGlobalAttributes() {
    return [
      {
        types: IDENTIFIED_BLOCKS,
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-block-id"),
            renderHTML: (attributes) =>
              typeof attributes.blockId === "string" && attributes.blockId.length > 0
                ? { "data-block-id": attributes.blockId }
                : {},
          },
          updatedBy: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-updated-by"),
            renderHTML: (attributes) =>
              typeof attributes.updatedBy === "string" && attributes.updatedBy.length > 0
                ? { "data-updated-by": attributes.updatedBy }
                : {},
          },
        },
      },
    ];
  },
});
