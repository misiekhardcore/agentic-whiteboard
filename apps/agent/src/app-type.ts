import type { HttpErrorResponses } from "@v2/http/app";
import type { ApplyGlobalResponse } from "hono/client";

import type { app } from "./app";

export type AgentAppType = ApplyGlobalResponse<typeof app, HttpErrorResponses>;
