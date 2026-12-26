import { fileURLToPath } from "node:url";

import { loadEnvironment } from "@v2/config/env";
import { createCanvasRoom } from "@v2/db/canvas-room";
import { createDocRoom } from "@v2/db/doc-room";

import { createCanvasService } from "./canvas-service";
import { createChangeDispatcher } from "./change-dispatcher";
import { resolveCanvasServiceConfig, resolveDocServiceConfig } from "./config";
import { createDocService } from "./doc-service";
import { realtimeChangeSender } from "./realtime-broadcast";

loadEnvironment(fileURLToPath(new URL("../../../", import.meta.url)));

const config = resolveDocServiceConfig();
const log = (message: string) => console.warn(`[doc] ${message}`);
const stores = createDocRoom(config.databaseUrl);
const dispatcher = createChangeDispatcher({
  outbox: stores.outbox,
  send: realtimeChangeSender(config.realtime),
  log,
});

const service = createDocService({
  snapshots: stores.snapshots,
  leaseStore: stores.leases,
  secret: config.secret,
  instanceId: config.instanceId,
  leaseSeconds: config.leaseSeconds,
  dispatcher,
  log,
});

const port = await service.listen(config.port);
dispatcher.start();
console.info(`[doc] document service ${config.instanceId} listening on :${port}`);

const canvasConfig = resolveCanvasServiceConfig();
const canvasStores = createCanvasRoom(canvasConfig.databaseUrl);
const canvasService = createCanvasService({
  dataDir: canvasConfig.dataDir,
  secret: canvasConfig.secret,
  instanceId: canvasConfig.instanceId,
  leaseSeconds: canvasConfig.leaseSeconds,
  stateStore: (roomId) => canvasStores.stateStore(roomId),
  leaseStore: canvasStores.leases,
});
const canvasPort = await canvasService.listen(canvasConfig.port);
console.info(`[canvas] canvas service listening on :${canvasPort}`);

let stopping = false;

async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;

  console.info(`[doc] ${signal} received, flushing rooms`);
  dispatcher.stop();
  await Promise.all([service.destroy(), canvasService.destroy()]);
  await stores.close();
  await canvasStores.close();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
