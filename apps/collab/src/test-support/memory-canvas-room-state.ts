import type { CanvasRoomState, CanvasRoomStateStore } from "@v2/db/canvas-room-state";

export function createInMemoryCanvasRoomStateStore(
  seed: CanvasRoomState = { revision: 1, applied: {}, revoked: false },
): CanvasRoomStateStore {
  let state: CanvasRoomState = { ...seed, applied: { ...seed.applied } };

  const copy = (): CanvasRoomState => ({ ...state, applied: { ...state.applied } });

  return {
    read: () => Promise.resolve(copy()),

    apply({ actionId, mode }) {
      const revision = mode === "server" ? state.revision + 1 : state.revision;
      state = {
        ...state,
        revision,
        applied: { ...state.applied, [actionId]: mode === "server" ? revision : 0 },
      };
      return Promise.resolve(copy());
    },

    ack({ actionId, revision }) {
      if (state.applied[actionId] !== 0 || revision !== state.revision + 1)
        return Promise.resolve(null);

      state = { ...state, revision, applied: { ...state.applied, [actionId]: revision } };
      return Promise.resolve(copy());
    },

    revoke(revoked) {
      state = { ...state, revoked };
      return Promise.resolve(copy());
    },
  };
}
