import { docConnection, invoke } from "@v2/capabilities";
import { ROOM_TOKEN_TTL_SECONDS } from "@v2/contracts";
import type { RefusalCode } from "@v2/contracts";
import type { FetchLike } from "@v2/room-client";

import { capabilityContext } from "./capability-context";
import { probeDocService } from "./doc-service";
import type { DocService } from "./doc-service";
import type { SessionActor } from "./identity/types";
import { mintWorkspaceRoomToken } from "./room-token";

export type DocConnection = {
  url: string;
  token: string;
  documentName: string;
  readOnly: boolean;
  expiresAt: number;
};

export type DocSession =
  | { state: "ready"; connection: DocConnection }
  | { state: "unavailable"; message: string }
  | { state: "refused"; code: RefusalCode; message: string };

export async function loadDocSession({
  workspaceId,
  session,
  headers,
  service,
  fetchImpl = fetch,
  now = Date.now(),
}: {
  workspaceId: string;
  session: SessionActor;
  headers?: Headers;
  service: DocService | null;
  fetchImpl?: FetchLike;
  now?: number;
}): Promise<DocSession> {
  if (service === null) {
    return {
      state: "unavailable",
      message: "The document service is not running for this deployment.",
    };
  }

  if (!(await probeDocService(service, fetchImpl))) {
    return {
      state: "unavailable",
      message: "The document service is not answering right now.",
    };
  }

  const result = await invoke(docConnection, capabilityContext(session, headers), {
    workspaceId,
  });
  if (!result.ok) {
    return { state: "refused", code: result.code, message: result.error };
  }

  const actor = session.actor;
  const { token, readOnly } = mintWorkspaceRoomToken({
    audience: "doc",
    secret: service.secret,
    userId: actor.userId,
    roomId: result.documentName,
    organizationId: actor.organizationId,
    permission: result.permission,
    archived: result.archived,
    now,
  });

  return {
    state: "ready",
    connection: {
      url: service.wsUrl,
      token,
      documentName: result.documentName,
      readOnly,
      expiresAt: Math.floor(now / 1000) + ROOM_TOKEN_TTL_SECONDS,
    },
  };
}
