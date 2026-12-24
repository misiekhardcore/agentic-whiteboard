import { createCanvasService } from "./canvas-service";

export type CreateCanvasAppOptions = {
  dataDir?: string;
  secret?: string;
  instanceId?: string;
};

export function createCanvasApp(options: CreateCanvasAppOptions = {}) {
  const service = createCanvasService({
    dataDir: options.dataDir,
    secret: options.secret ?? "canvas-secret",
    instanceId: options.instanceId ?? "canvas-default",
  });

  return service.app;
}

export const app = createCanvasApp();
