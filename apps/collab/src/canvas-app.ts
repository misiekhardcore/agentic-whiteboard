import { required } from "@v2/config/env/read";
import { createCanvasRoom } from "@v2/db/canvas-room";

import { createCanvasService } from "./canvas-service";

export type CreateCanvasAppOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
};

export function createCanvasApp(options: CreateCanvasAppOptions = {}) {
  const databaseUrl = required(
    process.env,
    "DATABASE_URL",
    "it holds the canvas room state and leases.",
  );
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
