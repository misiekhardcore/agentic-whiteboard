import type { HttpErrorResponses } from "@v2/http/app";
import type { ApplyGlobalResponse } from "hono/client";

import type { app as canvasApp } from "./canvas-app";
import type { app as docApp } from "./doc-app";

export type DocAppType = ApplyGlobalResponse<typeof docApp, HttpErrorResponses>;
export type CanvasAppType = ApplyGlobalResponse<typeof canvasApp, HttpErrorResponses>;
