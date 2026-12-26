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
    throw new Error("createCanvasApp requires a DATABASE_URL");
  }

  const service = createCanvasService({
    dataDir: options.dataDir,
    secret: options.secret ?? "canvas-secret",
    instanceId: options.instanceId ?? "canvas-default",
    databaseUrl,
  });

  return service.app;
}

export const app = createCanvasApp();
