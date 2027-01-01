import type { Refusal } from "@v2/contracts";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import type { HttpErrorBody } from "../http-error";

import { REFUSAL_STATUS } from "./refusalStatus";

export function refusalHttp(refusal: Pick<Refusal, "code" | "error">): {
  status: ContentfulStatusCode;
  body: HttpErrorBody;
} {
  return {
    status: REFUSAL_STATUS[refusal.code],
    body: { code: refusal.code, error: refusal.error },
  };
}
