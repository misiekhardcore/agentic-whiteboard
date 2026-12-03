import { isCanvasContent, isDocProjection, revisionString, RoomOwnerError } from "@v2/contracts";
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
export type RoomClient = RoomOwnerPort & Required<Pick<RoomOwnerPort, "presence" | "ack">>;

export type RoomClientOptions = {
  doc: RoomService | null;
  canvas: RoomService | null;
  fetchImpl?: FetchLike;
};

type ApplyBody = {
  revision?: unknown;
  applied?: unknown;
  mode?: unknown;
  action?: unknown;
  expectedRevision?: unknown;
};

type DoorInit = { method?: "GET" | "POST"; body?: unknown };

const SERVICE_NAMES = { doc: "document", canvas: "canvas" } as const;

const ROOM_OWNER_ERROR_CODES: readonly RoomOwnerErrorCode[] = [
  "invalid-input",
  "not-found",
  "read-only",
  "conflict",
  "unavailable",
];

function isRoomOwnerErrorCode(value: unknown): value is RoomOwnerErrorCode {
  return ROOM_OWNER_ERROR_CODES.some((code) => code === value);
}

async function errorFrom(
  response: Response,
  fallback: RoomOwnerErrorCode,
  service: string,
): Promise<RoomOwnerError> {
  let code = fallback;

  try {
    const body = (await response.json()) as { code?: unknown };
    if (isRoomOwnerErrorCode(body.code)) code = body.code;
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
 * server reads a room, applies an operation once per request key, saves on
 * demand and closes live sessions on archive.
 */
export function createRoomClient(options: RoomClientOptions): RoomClient {
  const fetchImpl = options.fetchImpl ?? fetch;

  function serviceFor(room: RoomRef): RoomService {
    if (room.kind !== "doc" && room.kind !== "canvas") {
      throw new RoomOwnerError("not-found", "That room has no owner.");
    }

    const service = options[room.kind];
    if (service === null) {
      throw new RoomOwnerError(
        "not-found",
        `The ${SERVICE_NAMES[room.kind]} service is not configured.`,
      );
    }

    return service;
  }

  /**
   * One door on the room's own service: its address, the credential, the body
   * and the refusal are the same everywhere, so a door cannot forget one.
   */
  async function door(
    service: RoomService,
    room: RoomRef,
    name: string,
    fallback: RoomOwnerErrorCode,
    init: DoorInit = {},
  ): Promise<Response> {
    const response = await fetchImpl(`${service.httpUrl}/${name}/${encodeURIComponent(room.id)}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${service.secret}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      cache: "no-store",
    });

    if (!response.ok) throw await errorFrom(response, fallback, SERVICE_NAMES[room.kind]);

    return response;
  }

  async function bodyOf<Shape>(response: Response): Promise<Shape> {
    return (await response.json()) as Shape;
  }

  return {
    async snapshot(room: RoomRef): Promise<Snapshot> {
      const service = serviceFor(room);
      const body = await bodyOf<{ revision?: unknown; content?: unknown }>(
        await door(service, room, "snapshot", "not-found"),
      );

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

      return { room, revision: revisionString(revision), content };
    },

    async apply(input: ApplyInput): Promise<ApplyResult> {
      const service = serviceFor(input.room);
      const body = await bodyOf<ApplyBody>(
        await door(service, input.room, "apply", "unavailable", {
          method: "POST",
          body: {
            actor: input.actor,
            idempotencyKey: input.idempotencyKey,
            ops: input.ops,
            mode: input.mode ?? "auto",
          },
        }),
      );

      const revision = readNumber(body.revision);
      const applied = readNumber(body.applied);
      if (revision === null || applied === null) {
        throw new Error("The room service returned no apply result.");
      }

      const mode = body.mode === "client" ? "client" : "server";
      const expectedRevision = readNumber(body.expectedRevision);

      return {
        revision: revisionString(revision),
        applied,
        mode,
        ...(body.action === undefined ? {} : { action: body.action as ApplyResult["action"] }),
        ...(expectedRevision === null ? {} : { expectedRevision }),
      };
    },

    async save(room: RoomRef): Promise<SaveResult> {
      const service = serviceFor(room);
      const body = await bodyOf<{ revision?: unknown }>(
        await door(service, room, "save", "unavailable", { method: "POST" }),
      );

      const revision = readNumber(body.revision);
      if (revision === null) throw new Error("The room service returned no revision.");

      return { revision: revisionString(revision) };
    },

    async revoke(room: RoomRef): Promise<void> {
      // A room whose service was never configured has no live sessions to close.
      if (options[room.kind] === null) return;

      await door(serviceFor(room), room, "revoke", "unavailable", { method: "POST" });
    },

    async presence(room: RoomRef): Promise<{ boards: number }> {
      // A document room has no board to count; only the canvas asks.
      if (room.kind === "doc") return { boards: 0 };

      const body = await bodyOf<{ boards?: unknown }>(
        await door(serviceFor(room), room, "presence", "not-found"),
      );

      return { boards: readNumber(body.boards) ?? 0 };
    },

    async ack(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult> {
      const body = await bodyOf<{ applied?: unknown; revision?: unknown }>(
        await door(serviceFor(room), room, "ack", "conflict", {
          method: "POST",
          body: input,
        }),
      );

      return { applied: body.applied === true, revision: readNumber(body.revision) ?? 0 };
    },
  };
}
