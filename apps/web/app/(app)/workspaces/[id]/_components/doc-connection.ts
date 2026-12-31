import { isRecord } from "@v2/contracts";

import { apiClient, apiOutcome } from "@/src/api/client";

export type DocConnection = {
  url: string;
  token: string;
  documentName: string;
  readOnly: boolean;
  expiresAt: number;
};

function readConnection(body: unknown): DocConnection | null {
  if (!isRecord(body)) return null;

  const url = body.url;
  const token = body.token;
  const documentName = body.documentName;
  const readOnly = body.readOnly;
  const expiresAt = body.expiresAt;

  if (
    typeof url !== "string" ||
    typeof token !== "string" ||
    typeof documentName !== "string" ||
    typeof readOnly !== "boolean"
  ) {
    return null;
  }

  return {
    url,
    token,
    documentName,
    readOnly,
    expiresAt: typeof expiresAt === "number" ? expiresAt : 0,
  };
}

export async function requestDocConnection(
  workspaceId: string,
  shareToken?: string,
): Promise<DocConnection> {
  const request =
    shareToken === undefined
      ? () =>
          apiClient().api.doc[":workspaceId"].token.$get(
            { param: { workspaceId: encodeURIComponent(workspaceId) } },
            { init: { cache: "no-store" } },
          )
      : () =>
          apiClient().api.share[":token"].doc.token.$get(
            { param: { token: encodeURIComponent(shareToken) } },
            { init: { cache: "no-store" } },
          );

  const outcome = await apiOutcome(
    request,
    readConnection,
    "document connection response was incomplete",
  );

  if (!outcome.ok) {
    if (outcome.status === 200) {
      throw new Error("document connection response was incomplete");
    }

    throw new Error(`document connection refused with status ${outcome.status}`);
  }

  const { url, token, documentName, readOnly, expiresAt } = outcome;
  return { url, token, documentName, readOnly, expiresAt };
}
