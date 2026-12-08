import { DOC_REVISION_FIELD } from "@v2/contracts";
import type * as Y from "yjs";

import {
  DOC_BLOCKS_FIELD,
  DOC_META,
  isRevisionOrigin,
  revisionOf,
  REVISION_ORIGIN,
} from "./doc-blocks";

export const DEFAULT_REVISION_DEBOUNCE_MS = 1_000;

type Tracked = {
  fragment: Y.XmlFragment;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  observer: (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => void;
};

export type RevisionTracker = {
  watch(roomId: string, document: Y.Doc): void;
  flush(roomId: string, document: Y.Doc): number;
  markClean(roomId: string): void;
  forget(roomId: string): void;
  dispose(): void;
};

export function createRevisionTracker({
  debounceMs = DEFAULT_REVISION_DEBOUNCE_MS,
}: {
  debounceMs?: number;
} = {}): RevisionTracker {
  const tracked = new Map<string, Tracked>();

  const bump = (document: Y.Doc): number => {
    let revision = revisionOf(document);

    document.transact(() => {
      revision = revisionOf(document) + 1;
      document.getMap(DOC_META).set(DOC_REVISION_FIELD, revision);
    }, REVISION_ORIGIN);

    return revision;
  };

  const clear = (entry: Tracked): void => {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  };

  return {
    watch(roomId, document) {
      if (tracked.has(roomId)) return;

      const fragment = document.getXmlFragment(DOC_BLOCKS_FIELD);
      const entry: Tracked = {
        fragment,
        dirty: false,
        timer: null,
        observer: (_events, transaction) => {
          if (isRevisionOrigin(transaction.origin)) return;

          entry.dirty = true;
          clear(entry);
          entry.timer = setTimeout(() => {
            entry.timer = null;
            if (!entry.dirty) return;

            entry.dirty = false;
            bump(document);
          }, debounceMs);
          entry.timer.unref?.();
        },
      };

      tracked.set(roomId, entry);
      fragment.observeDeep(entry.observer);
    },

    flush(roomId, document) {
      const entry = tracked.get(roomId);
      if (entry === undefined || !entry.dirty) return revisionOf(document);

      clear(entry);
      entry.dirty = false;
      return bump(document);
    },

    markClean(roomId) {
      const entry = tracked.get(roomId);
      if (entry === undefined) return;

      clear(entry);
      entry.dirty = false;
    },

    forget(roomId) {
      const entry = tracked.get(roomId);
      if (entry === undefined) return;

      clear(entry);
      entry.fragment.unobserveDeep(entry.observer);
      tracked.delete(roomId);
    },

    dispose() {
      for (const roomId of [...tracked.keys()]) this.forget(roomId);
    },
  };
}
