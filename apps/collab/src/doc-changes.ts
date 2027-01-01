import { isTransactionOrigin } from "@hocuspocus/server";
import { auditSummary } from "@v2/contracts";
import type { AuditSummary } from "@v2/contracts";
import type * as Y from "yjs";

import { DOC_BLOCKS_FIELD, isRevisionOrigin, projectIdentifiedBlocks } from "./doc-blocks";

export type DocChangeKind = "DOC_EDITED" | "DOC_SAVED";

export type DocChange = {
  actorUserId: string;
  organizationId: string;
  kind: DocChangeKind;
  summary: AuditSummary;
};

type Pending = {
  organizationId: string;
  added: Set<string>;
  modified: Set<string>;
  removed: Set<string>;
};

type Tracked = {
  fragment: Y.XmlFragment;
  blocks: Map<string, string>;
  pending: Map<string, Pending>;
  observer: (events: Y.YEvent<Y.AbstractType<unknown>>[], transaction: Y.Transaction) => void;
};

export type DocChangeTracker = {
  watch(roomId: string, document: Y.Doc): void;
  flush(roomId: string, kind: DocChangeKind): DocChange[];
  forget(roomId: string): void;
  dispose(): void;
};

function signatureOf(fragment: Y.XmlFragment): Map<string, string> {
  return new Map(
    projectIdentifiedBlocks(fragment).map((block) => [
      block.id,
      `${block.kind}\u0000${block.level ?? ""}\u0000${block.text}`,
    ]),
  );
}

function actorOf(origin: unknown): { userId: string; organizationId: string } | null {
  if (!isTransactionOrigin(origin)) return null;
  if (origin.source !== "connection") return null;

  const context: unknown = origin.connection.context;
  if (typeof context !== "object" || context === null) return null;

  const userId = "userId" in context ? context.userId : undefined;
  const organizationId = "organizationId" in context ? context.organizationId : undefined;
  if (typeof userId !== "string" || userId.length === 0) return null;
  if (typeof organizationId !== "string" || organizationId.length === 0) return null;

  return { userId, organizationId };
}

function diffOf(
  before: Map<string, string>,
  after: Map<string, string>,
): { added: string[]; modified: string[]; removed: string[] } {
  const added: string[] = [];
  const modified: string[] = [];

  for (const [id, signature] of after) {
    const previous = before.get(id);
    if (previous === undefined) added.push(id);
    else if (previous !== signature) modified.push(id);
  }

  const removed = [...before.keys()].filter((id) => !after.has(id));

  return { added, modified, removed };
}

function summaryOf(pending: Pending): AuditSummary | null {
  const added = new Set([...pending.added].filter((id) => !pending.removed.has(id)));
  const removed = new Set([...pending.removed].filter((id) => !pending.added.has(id)));
  const modified = new Set(
    [...pending.modified].filter((id) => !added.has(id) && !removed.has(id)),
  );

  return auditSummary({
    added: added.size,
    modified: modified.size,
    removed: removed.size,
    ids: [...added, ...modified, ...removed],
  });
}

export function createDocChangeTracker(): DocChangeTracker {
  const tracked = new Map<string, Tracked>();

  return {
    watch(roomId, document) {
      if (tracked.has(roomId)) return;

      const fragment = document.getXmlFragment(DOC_BLOCKS_FIELD);
      const entry: Tracked = {
        fragment,
        blocks: signatureOf(fragment),
        pending: new Map(),
        observer: (_events, transaction) => {
          const after = signatureOf(fragment);

          if (!isRevisionOrigin(transaction.origin)) {
            const actor = actorOf(transaction.origin);
            const diff = diffOf(entry.blocks, after);

            if (
              actor !== null &&
              diff.added.length + diff.modified.length + diff.removed.length > 0
            ) {
              const pending = entry.pending.get(actor.userId) ?? {
                organizationId: actor.organizationId,
                added: new Set<string>(),
                modified: new Set<string>(),
                removed: new Set<string>(),
              };

              for (const id of diff.added) pending.added.add(id);
              for (const id of diff.modified) pending.modified.add(id);
              for (const id of diff.removed) pending.removed.add(id);
              entry.pending.set(actor.userId, pending);
            }
          }

          entry.blocks = after;
        },
      };

      tracked.set(roomId, entry);
      fragment.observeDeep(entry.observer);
    },

    flush(roomId, kind) {
      const entry = tracked.get(roomId);
      if (entry === undefined) return [];

      const changes: DocChange[] = [];
      for (const [actorUserId, pending] of entry.pending) {
        const summary = summaryOf(pending);
        if (summary !== null) {
          changes.push({ actorUserId, organizationId: pending.organizationId, kind, summary });
        }
      }

      entry.pending.clear();
      return changes;
    },

    forget(roomId) {
      const entry = tracked.get(roomId);
      if (entry === undefined) return;

      entry.fragment.unobserveDeep(entry.observer);
      tracked.delete(roomId);
    },

    dispose() {
      for (const roomId of [...tracked.keys()]) this.forget(roomId);
    },
  };
}
