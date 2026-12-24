/**
 * One connection attempt's address, freshly minted. Called for the first
 * connection and for every reconnect, so a token is never reused after it
 * expires.
 */
import { client } from "@/src/api/client";

export async function requestCanvasConnection(workspaceId: string): Promise<string> {
  const response = await client.api.canvas[":workspaceId"].token.$get(
    { param: { workspaceId } },
    { init: { cache: "no-store" } },
  );

  if (!response.ok) {
    throw new Error(`canvas connection refused with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const uri = (body as { uri?: unknown }).uri;
  if (typeof uri !== "string" || uri.length === 0) {
    throw new Error("canvas connection response carried no address");
  }

  return uri;
}
