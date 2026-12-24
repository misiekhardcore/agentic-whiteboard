import type { Outcome } from "@v2/contracts";

import { readFailureBody } from "./readFailure";

const FAILED = "The request failed.";

export type HttpFailureDetail = {
  status: number;
  error: string;
  code?: string;
};

export type HttpFailure = Outcome<never, HttpFailureDetail>;

export async function parseHttpError(
  response: {
    status: number;
    json(): Promise<unknown>;
  },
  fallback: string = FAILED,
): Promise<HttpFailure> {
  const { error, code } = await readFailureBody(response);

  return { ok: false, status: response.status, code: code ?? undefined, error: error ?? fallback };
}
