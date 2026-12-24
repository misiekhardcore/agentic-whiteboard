export type DocConnection = {
  url: string;
  token: string;
  documentName: string;
  readOnly: boolean;
  expiresAt: number;
};

export async function requestDocConnection(workspaceId: string): Promise<DocConnection> {
  const response = await fetch(`/api/doc/${encodeURIComponent(workspaceId)}/token`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`document connection refused with status ${response.status}`);
  }

  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null) {
    throw new Error("document connection response was incomplete");
  }

  const url = "url" in body ? body.url : undefined;
  const token = "token" in body ? body.token : undefined;
  const documentName = "documentName" in body ? body.documentName : undefined;
  const readOnly = "readOnly" in body ? body.readOnly : undefined;
  const expiresAt = "expiresAt" in body ? body.expiresAt : undefined;

  if (
    typeof url !== "string" ||
    typeof token !== "string" ||
    typeof documentName !== "string" ||
    typeof readOnly !== "boolean"
  ) {
    throw new Error("document connection response was incomplete");
  }

  return {
    url,
    token,
    documentName,
    readOnly,
    expiresAt: typeof expiresAt === "number" ? expiresAt : 0,
  };
}
