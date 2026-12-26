import { createCanvasService } from "./canvas-service";
import { createInMemoryCanvasRoomStateStore } from "./test-support/memory-canvas-room-state";
import { memoryStores } from "./test-support/memory-stores";

export type CreateCanvasAppOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
};

export function createCanvasApp(options: CreateCanvasAppOptions = {}) {
  const stores = memoryStores();
  const service = createCanvasService({
    dataDir: options.dataDir,
    secret: options.secret ?? "canvas-secret",
    instanceId: options.instanceId ?? "canvas-default",
    stateStore: () => createInMemoryCanvasRoomStateStore(),
    leaseStore: stores.leaseStore,
  });

  return service.app;
}

export const app = createCanvasApp();
