import { isDocProjection, RoomOwnerError } from "@v2/contracts";
import type {
  ApplyInput,
  ApplyResult,
  RoomOwnerErrorCode,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";

export type DocService = {
  httpUrl: string;
  secret: string;
};

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type DocServiceEnvironment = {
  DOC_SERVICE_INTERNAL_URL?: string;
  DOC_SERVICE_URL?: string;
  DOC_SERVICE_SECRET?: string;
};

function httpOriginOf(wsUrl: string): string {
  return wsUrl.replace(/^ws/, "http").replace(/\/+$/, "");
}

/** The room owner's address, from the service's own environment. */
export function docServiceFromEnvironment(
  env: DocServiceEnvironment = process.env,
): DocService | null {
  const secret = env.DOC_SERVICE_SECRET;
  if (secret === undefined || secret.length === 0) return null;

  const internal = env.DOC_SERVICE_INTERNAL_URL;
  if (internal !== undefined && internal.length > 0) {
    return { httpUrl: internal.replace(/\/+$/, ""), secret };
  }

  const wsUrl = env.DOC_SERVICE_URL;
  if (wsUrl === undefined || wsUrl.length === 0) return null;

  return { httpUrl: httpOriginOf(wsUrl), secret };
}

function roomUrl(service: DocService, door: string, room: RoomRef): string {
  return `${service.httpUrl}/${door}/${encodeURIComponent(room.id)}`;
}

async function errorFrom(
  response: Response,
  fallback: RoomOwnerErrorCode,
): Promise<RoomOwnerError> {
  let code = fallback;

  try {
    const body = (await response.json()) as { code?: unknown };
    if (
      body.code === "invalid-ops" ||
      body.code === "room-not-found" ||
      body.code === "room-revoked" ||
      body.code === "apply-refused"
    ) {
      code = body.code;
    }
  } catch {
    // A non-JSON refusal is still a refusal; the status is enough to report it.
  }

  return new RoomOwnerError(code, `The document service answered ${response.status}.`);
}

/**
 * The agent's client for the document room owner. Content only ever moves
 * through this port; the agent never speaks Yjs. This slice reads snapshots;
 * the write doors exist so the port is the same one a person's call uses.
 */
export function createDocRoomOwner(
  service: DocService | null,
  fetchImpl: FetchLike = fetch,
): RoomOwnerPort {
  const requireService = (): DocService => {
    if (service === null) {
      throw new RoomOwnerError("room-not-found", "The document service is not configured.");
    }
    return service;
  };

  return {
    async snapshot(room): Promise<Snapshot> {
      const current = requireService();
      const response = await fetchImpl(roomUrl(current, "snapshot", room), {
        headers: { authorization: `Bearer ${current.secret}` },
        cache: "no-store",
      });

      if (!response.ok) throw await errorFrom(response, "room-not-found");

      const body = (await response.json()) as { revision?: unknown; content?: unknown };
      if (typeof body.revision !== "number") {
        throw new Error("The document service returned no revision.");
      }

      return {
        room,
        revision: `rev-${body.revision}`,
        content: isDocProjection(body.content) ? body.content : null,
      };
    },

    async apply(input: ApplyInput): Promise<ApplyResult> {
      const current = requireService();
      const response = await fetchImpl(roomUrl(current, "apply", input.room), {
        method: "POST",
        headers: {
          authorization: `Bearer ${current.secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          ops: input.ops,
        }),
        cache: "no-store",
      });

      if (!response.ok) throw await errorFrom(response, "apply-refused");

      const body = (await response.json()) as { revision?: unknown; applied?: unknown };
      if (typeof body.revision !== "number" || typeof body.applied !== "number") {
        throw new Error("The document service returned no apply result.");
      }

      return { revision: `rev-${body.revision}`, applied: body.applied };
    },

    async save(room): Promise<SaveResult> {
      const current = requireService();
      const response = await fetchImpl(roomUrl(current, "save", room), {
        method: "POST",
        headers: { authorization: `Bearer ${current.secret}` },
        cache: "no-store",
      });

      if (!response.ok) throw await errorFrom(response, "apply-refused");

      const body = (await response.json()) as { revision?: unknown };
      if (typeof body.revision !== "number") {
        throw new Error("The document service returned no revision.");
      }

      return { revision: `rev-${body.revision}` };
    },

    async revoke(room): Promise<void> {
      if (service === null) return;

      const response = await fetchImpl(roomUrl(service, "revoke", room), {
        method: "POST",
        headers: { authorization: `Bearer ${service.secret}` },
        cache: "no-store",
      });

      if (!response.ok) throw await errorFrom(response, "apply-refused");
    },
  };
}
