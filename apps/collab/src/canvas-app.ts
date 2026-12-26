import { createCanvasRoom } from "@v2/db/canvas-room";

import { createCanvasService } from "./canvas-service";

export type CreateCanvasAppOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
  databaseUrl?: string;
};

export function createCanvasApp(options: CreateCanvasAppOptions = {}) {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  if (databaseUrl === undefined) {
    throw new Error("DATABASE_URL is required to run the canvas app.");
  }
  const stores = createCanvasRoom(databaseUrl);

  const service = createCanvasService({
    dataDir: options.dataDir,
    secret: options.secret ?? "canvas-secret",
    instanceId: options.instanceId ?? "canvas-default",
    stateStore: (roomId) => stores.stateStore(roomId),
    leaseStore: stores.leases,
  });

  return service.app;
}

export const app = createCanvasApp();
