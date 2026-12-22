import type { AuditChange, ChangeAnnouncement, Outcome } from "@v2/contracts";
import type {
  ChangeOutboxStore,
  DocSnapshotStore,
  DocWorkspaceTarget,
  LeaseClaim,
  RoomLeaseStore,
} from "@v2/db/doc-room";

export type MemoryOutboxRow = {
  id: string;
  surface: string;
  transactionId: string;
  topic: string;
  keys: string[];
  at: string;
  deliveredAt: string | null;
};

export type MemoryStores = {
  snapshots: DocSnapshotStore;
  leaseStore: RoomLeaseStore;
  outboxStore: ChangeOutboxStore;
  state: Map<string, Uint8Array>;
  rooms: Set<string>;
  holders: Map<string, string>;
  changes: AuditChange[];
  outbox: MemoryOutboxRow[];
  targets: Map<string, DocWorkspaceTarget>;
};

export function memoryStores(): MemoryStores {
  const state = new Map<string, Uint8Array>();
  const rooms = new Set<string>();
  const holders = new Map<string, string>();
  const changes: AuditChange[] = [];
  const outbox: MemoryOutboxRow[] = [];
  const targets = new Map<string, DocWorkspaceTarget>();

  return {
    state,
    rooms,
    holders,
    changes,
    outbox,
    targets,

    outboxStore: {
      pending(limit) {
        return Promise.resolve(
          outbox
            .filter((row) => row.deliveredAt === null)
            .slice(0, limit)
            .map((row) => ({
              id: row.id,
              surface: row.surface,
              transactionId: row.transactionId,
              topic: row.topic,
              keys: [...row.keys],
              at: row.at,
            })),
        );
      },

      acknowledge(id) {
        const row = outbox.find((candidate) => candidate.id === id);
        if (row !== undefined && row.deliveredAt === null) {
          row.deliveredAt = new Date().toISOString();
        }
        return Promise.resolve();
      },
    },

    snapshots: {
      load(roomId) {
        if (!rooms.has(roomId)) {
          return Promise.resolve({ exists: false, state: null });
        }

        return Promise.resolve({
          exists: true,
          state: state.get(roomId) ?? null,
        });
      },

      ensure(roomId) {
        rooms.add(roomId);
        return Promise.resolve();
      },

      save(roomId, update) {
        rooms.add(roomId);
        state.set(roomId, Uint8Array.from(update));
        return Promise.resolve();
      },

      saveWithChanges(roomId, update, rows, announcement?: ChangeAnnouncement) {
        rooms.add(roomId);
        state.set(roomId, Uint8Array.from(update));
        changes.push(...rows);
        if (
          announcement !== undefined &&
          !outbox.some(
            (row) =>
              row.surface === announcement.surface &&
              row.transactionId === announcement.transactionId,
          )
        ) {
          outbox.push({
            id: `outbox-${outbox.length + 1}`,
            surface: announcement.surface,
            transactionId: announcement.transactionId,
            topic: announcement.topic,
            keys: [...announcement.keys],
            at: new Date().toISOString(),
            deliveredAt: null,
          });
        }
        return Promise.resolve();
      },

      workspaceOf(roomId) {
        return Promise.resolve(
          targets.get(roomId) ?? { workspaceId: "ws-1", organizationId: "org-1" },
        );
      },
    },

    leaseStore: {
      acquire({ roomId, holder }): Promise<LeaseClaim> {
        const current = holders.get(roomId);
        if (current !== undefined && current !== holder) {
          return Promise.resolve({ ok: false, holder: current });
        }
        holders.set(roomId, holder);
        return Promise.resolve({ ok: true });
      },

      renew({ roomId, holder }): Promise<Outcome> {
        return Promise.resolve(holders.get(roomId) === holder ? { ok: true } : { ok: false });
      },

      release({ roomId, holder }) {
        if (holders.get(roomId) === holder) holders.delete(roomId);
        return Promise.resolve();
      },
    },
  };
}
