import type { HttpErrorResponses } from "@v2/http/app";
import type { ApplyGlobalResponse } from "hono/client";

import type { createCanvasService } from "./canvas-service";
import type { createDocService } from "./doc-service";

export type DocAppType = ApplyGlobalResponse<
  ReturnType<typeof createDocService>["app"],
  HttpErrorResponses
>;
export type CanvasAppType = ApplyGlobalResponse<
  ReturnType<typeof createCanvasService>["app"],
  HttpErrorResponses
>;
