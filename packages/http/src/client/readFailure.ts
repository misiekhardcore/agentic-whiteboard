import { isRecord } from "@v2/contracts/guards";

export type FailureBody = { error: string | null; code: string | null };

export async function readFailureBody(response: {
  json(): Promise<unknown>;
}): Promise<FailureBody> {
  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body)) return { error: null, code: null };

  return {
    error: typeof body.error === "string" ? body.error : null,
    code: typeof body.code === "string" ? body.code : null,
  };
}

export async function readErrorText(
  response: { json(): Promise<unknown> },
  fallback: string,
): Promise<string> {
  return (await readFailureBody(response)).error ?? fallback;
}
