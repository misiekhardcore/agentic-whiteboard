import { isCanvasContent, isDocProjection, RoomOwnerError } from "@v2/contracts";
import type {
  AckResult,
  ApplyInput,
  ApplyResult,
  RoomOwnerErrorCode,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";

import type { FetchLike, RoomService } from "./service";

/** The client implements the canvas doors as well as the shared ones. */
export type RoomClient = RoomOwnerPort &
  Required<Pick<RoomOwnerPort, "presence" | "ack" | "actionState">>;

export type RoomClientOptions = {
  doc: RoomService | null;
  canvas: RoomService | null;
  fetchImpl?: FetchLike;
};

type Door = "snapshot" | "apply" | "save" | "revoke";

type ApplyBody = {
  revision?: unknown;
  applied?: unknown;
  mode?: unknown;
  action?: unknown;
  expectedRevision?: unknown;
};

const SERVICE_NAMES = { doc: "document", canvas: "canvas" } as const;

function roomUrl(service: RoomService, door: Door, room: RoomRef): string {
  return `${service.httpUrl}/${door}/${encodeURIComponent(room.id)}`;
}

async function errorFrom(
  response: Response,
  fallback: RoomOwnerErrorCode,
  service: string,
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

  return new RoomOwnerError(code, `The ${service} service answered ${response.status}.`);
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

/**
 * The app's client for the room owner ports. A document room and a canvas room
 * are owned by different services, so the room's kind chooses the address; the
 * doors and the error codes are the same on both.
 *
 * Content itself travels over the browser's socket. This port is how the
 * server reads a room, applies a batch once per request key, writes a snapshot
 * back and closes live sessions on archive.
 */
export function createRoomClient(options: RoomClientOptions): RoomClient {
  const fetchImpl = options.fetchImpl ?? fetch;

  function serviceFor(room: RoomRef): RoomService {
    if (room.kind !== "doc" && room.kind !== "canvas") {
      throw new RoomOwnerError("room-not-found", "That room has no owner.");
    }

    const service = options[room.kind];
    if (service === null) {
      throw new RoomOwnerError(
        "room-not-found",
        `The ${SERVICE_NAMES[room.kind]} service is not configured.`,
      );
    }

    return service;
  }

  return {
    async snapshot(room: RoomRef): Promise<Snapshot> {
      const service = serviceFor(room);
      const response = await fetchImpl(roomUrl(service, "snapshot", room), {
        headers: { authorization: `Bearer ${service.secret}` },
        cache: "no-store",
      });

      if (!response.ok) {
        throw await errorFrom(response, "room-not-found", SERVICE_NAMES[room.kind]);
      }

      const body = (await response.json()) as { revision?: unknown; content?: unknown };
      const revision = readNumber(body.revision);
      if (revision === null) throw new Error("The room service returned no revision.");

      const content =
        room.kind === "canvas"
          ? isCanvasContent(body.content)
            ? body.content
            : null
          : isDocProjection(body.content)
            ? body.content
            : null;

      return { room, revision: `rev-${revision}`, content };
    },

    async apply(input: ApplyInput): Promise<ApplyResult> {
      const service = serviceFor(input.room);
      const response = await fetchImpl(roomUrl(service, "apply", input.room), {
        method: "POST",
        headers: {
          authorization: `Bearer ${service.secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          ops: input.ops,
          mode: input.mode ?? "auto",
        }),
        cache: "no-store",
      });

      if (!response.ok) {
        throw await errorFrom(response, "apply-refused", SERVICE_NAMES[input.room.kind]);
      }

      const body = (await response.json()) as ApplyBody;
      const revision = readNumber(body.revision);
      const applied = readNumber(body.applied);
      if (revision === null || applied === null) {
        throw new Error("The room service returned no apply result.");
      }

      const mode = body.mode === "client" ? "client" : "server";

      return {
        revision: `rev-${revision}`,
        applied,
        mode,
        ...(body.action === undefined ? {} : { action: body.action as ApplyResult["action"] }),
        ...(readNumber(body.expectedRevision) === null
          ? {}
          : { expectedRevision: readNumber(body.expectedRevision) as number }),
      };
    },

    async save(room: RoomRef): Promise<SaveResult> {
      const service = serviceFor(room);
      const response = await fetchImpl(roomUrl(service, "save", room), {
        method: "POST",
        headers: { authorization: `Bearer ${service.secret}` },
        cache: "no-store",
      });

      if (!response.ok) {
        throw await errorFrom(response, "apply-refused", SERVICE_NAMES[room.kind]);
      }

      const body = (await response.json()) as { revision?: unknown };
      const revision = readNumber(body.revision);
      if (revision === null) throw new Error("The room service returned no revision.");

      return { revision: `rev-${revision}` };
    },

    async revoke(room: RoomRef): Promise<void> {
      // A room whose service was never configured has no live sessions to close.
      if (options[room.kind] === null) return;

      const service = serviceFor(room);
      const response = await fetchImpl(roomUrl(service, "revoke", room), {
        method: "POST",
        headers: { authorization: `Bearer ${service.secret}` },
        cache: "no-store",
      });

      if (!response.ok) {
        throw await errorFrom(response, "apply-refused", SERVICE_NAMES[room.kind]);
      }
    },

    async presence(room: RoomRef): Promise<{ boards: number }> {
      // A document room has no board to count; only the canvas asks.
      if (room.kind === "doc") return { boards: 0 };

      const service = serviceFor(room);
      const response = await fetchImpl(
        `${service.httpUrl}/presence/${encodeURIComponent(room.id)}`,
        {
          headers: { authorization: `Bearer ${service.secret}` },
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw await errorFrom(response, "room-not-found", SERVICE_NAMES[room.kind]);
      }

      const body = (await response.json()) as { boards?: unknown };
      return { boards: readNumber(body.boards) ?? 0 };
    },

    async ack(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult> {
      const service = serviceFor(room);
      const response = await fetchImpl(`${service.httpUrl}/ack/${encodeURIComponent(room.id)}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${service.secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(input),
        cache: "no-store",
      });

      if (!response.ok) {
        throw await errorFrom(response, "stale-action", SERVICE_NAMES[room.kind]);
      }

      const body = (await response.json()) as { applied?: unknown; revision?: unknown };
      return { applied: body.applied === true, revision: readNumber(body.revision) ?? 0 };
    },

    async actionState(room: RoomRef, actionId: string): Promise<AckResult> {
      const service = serviceFor(room);
      const response = await fetchImpl(
        `${service.httpUrl}/actions/${encodeURIComponent(room.id)}/${encodeURIComponent(actionId)}`,
        { headers: { authorization: `Bearer ${service.secret}` }, cache: "no-store" },
      );

      if (!response.ok) {
        throw await errorFrom(response, "room-not-found", SERVICE_NAMES[room.kind]);
      }

      const body = (await response.json()) as { applied?: unknown; revision?: unknown };
      return { applied: body.applied === true, revision: readNumber(body.revision) ?? 0 };
    },
  };
}
