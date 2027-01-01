import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import type { CanvasRoomStateStore } from "./canvas-room-state";
import { createPostgresCanvasRoomStateStore } from "./canvas-room-state";
import { createDatabase } from "./database";
import type { RoomLeaseStore } from "./room-lease";
import { createPostgresRoomLeaseStore } from "./room-lease";

export type CanvasRoomStores = {
  stateStore: (roomId: string) => CanvasRoomStateStore;
  leases: RoomLeaseStore;
};

export function canvasRoomStores(
  database: NodePgDatabase<Record<string, unknown>>,
): CanvasRoomStores {
  return {
    stateStore: (roomId) => createPostgresCanvasRoomStateStore({ db: database, roomId }),
    leases: createPostgresRoomLeaseStore({ db: database, table: "canvas_room_lease" }),
  };
}

export function createCanvasRoom(url: string): CanvasRoomStores & { close: () => Promise<void> } {
  const { database, pool } = createDatabase(url);

  return {
    ...canvasRoomStores(database),
    close: () => pool.end(),
  };
}
