import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const commentHighlightKey = new PluginKey("commentHighlight");

export const CommentHighlight = Extension.create({
  name: "commentHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: commentHighlightKey,
        state: {
          init() {
            return DecorationSet.empty;
          },
          apply(tr, old) {
            const meta: unknown = tr.getMeta(commentHighlightKey);
            if (meta !== undefined) {
              const ranges = meta as { from: number; to: number }[];
              const decorations = ranges
                .filter((range) => range.to > range.from)
                .map((range) =>
                  Decoration.inline(range.from, range.to, { class: "comment-highlight" }),
                );
              return DecorationSet.create(tr.doc, decorations);
            }
            return old.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return commentHighlightKey.getState(state) as DecorationSet;
          },
        },
      }),
    ];
  },
});
