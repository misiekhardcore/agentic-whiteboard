import { isRecord } from "@v2/contracts";

import { apiOutcome } from "@/src/api/client";
import type { ContentAccess } from "@/src/ui/content/access";
import { docTokenRequest } from "@/src/ui/content/endpoints";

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

export async function requestDocConnection(access: ContentAccess): Promise<DocConnection> {
  const outcome = await apiOutcome(
    docTokenRequest(access),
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
