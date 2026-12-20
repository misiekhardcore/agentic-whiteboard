import type { LeaseClaim, RoomLeaseStore } from "@v2/db/doc-room";

export type RoomLeases = {
  readonly holder: string;
  claim(roomId: string): Promise<LeaseClaim>;
  release(roomId: string): Promise<void>;
  renewAll(): Promise<void>;
  releaseAll(): Promise<void>;
};

export function createRoomLeases({
  store,
  holder,
  ttlSeconds,
  log,
  onLost,
}: {
  store: RoomLeaseStore;
  holder: string;
  ttlSeconds: number;
  log: (message: string) => void;
  onLost?: (roomId: string) => void;
}): RoomLeases {
  const claimed = new Set<string>();

  return {
    holder,

    async claim(roomId) {
      const claim = await store.acquire({ roomId, holder, ttlSeconds });
      if (claim.ok) claimed.add(roomId);
      return claim;
    },

    async release(roomId) {
      claimed.delete(roomId);
      await store.release({ roomId, holder });
    },

    async renewAll() {
      for (const roomId of [...claimed]) {
        const renewed = await store.renew({ roomId, holder, ttlSeconds });
        if (!renewed.ok) {
          claimed.delete(roomId);
          log(`lost the lease on ${roomId}`);
          onLost?.(roomId);
        }
      }
    },

    async releaseAll() {
      const rooms = [...claimed];
      claimed.clear();
      await Promise.allSettled(rooms.map((roomId) => store.release({ roomId, holder })));
    },
  };
}
