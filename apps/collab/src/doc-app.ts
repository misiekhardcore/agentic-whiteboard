import { createDocService } from "./doc-service";
import { memoryStores } from "./test-support/memory-stores";

export type CreateDocAppOptions = {
  secret?: string;
  instanceId?: string;
};

export function createDocApp(options: CreateDocAppOptions = {}) {
  const stores = memoryStores();
  const service = createDocService({
    snapshots: stores.snapshots,
    leaseStore: stores.leaseStore,
    secret: options.secret ?? "doc-secret",
    instanceId: options.instanceId ?? "doc-default",
    log: () => undefined,
  });

  return service.app;
}

export const app = createDocApp();
