import type { AuditChange, Outcome } from "@v2/contracts";
import type {
  DocSnapshotStore,
  DocWorkspaceTarget,
  LeaseClaim,
  RoomLeaseStore,
} from "@v2/db/doc-room";

export type MemoryStores = {
  snapshots: DocSnapshotStore;
  leaseStore: RoomLeaseStore;
  state: Map<string, Uint8Array>;
  rooms: Set<string>;
  holders: Map<string, string>;
  changes: AuditChange[];
  targets: Map<string, DocWorkspaceTarget>;
};

export function memoryStores(): MemoryStores {
  const state = new Map<string, Uint8Array>();
  const rooms = new Set<string>();
  const holders = new Map<string, string>();
  const changes: AuditChange[] = [];
  const targets = new Map<string, DocWorkspaceTarget>();

  return {
    state,
    rooms,
    holders,
    changes,
    targets,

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

      saveWithChanges(roomId, update, rows) {
        rooms.add(roomId);
        state.set(roomId, Uint8Array.from(update));
        changes.push(...rows);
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
