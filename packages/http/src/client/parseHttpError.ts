import type { Outcome } from "@v2/contracts";

const FAILED = "The request failed.";

export type HttpFailureDetail = {
  status: number;
  error: string;
  code?: string;
};

export type HttpFailure = Outcome<never, HttpFailureDetail>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function parseHttpError(response: {
  status: number;
  json(): Promise<unknown>;
}): Promise<HttpFailure> {
  const body: unknown = await response.json().catch(() => null);
  const record = isRecord(body) ? body : {};
  const error = typeof record.error === "string" ? record.error : FAILED;
  const code = typeof record.code === "string" ? record.code : undefined;

  return code === undefined
    ? { ok: false, status: response.status, error }
    : { ok: false, status: response.status, code, error };
}
