import type { HttpErrorResponses } from "@v2/http/app";
import type { ApplyGlobalResponse } from "hono/client";

import type { app } from "./app";

export type WebAppType = ApplyGlobalResponse<typeof app, HttpErrorResponses>;
