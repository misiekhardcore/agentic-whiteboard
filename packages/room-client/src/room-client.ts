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

async function readErrorCode(response: Response): Promise<unknown> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return body.code;
  } catch {
    return null;
  }
}

async function errorFrom(
  response: Response,
  fallback: RoomOwnerErrorCode,
  service: string,
): Promise<RoomOwnerError> {
  const body = await readErrorCode(response);
  const code = isRoomOwnerErrorCode(body) ? body : fallback;

  return new RoomOwnerError(code, `The ${service} service answered ${response.status}.`);
}

function readNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function readContent(room: RoomRef, value: unknown): Snapshot["content"] {
  if (room.kind === "canvas") return isCanvasContent(value) ? value : null;
  return isDocProjection(value) ? value : null;
}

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

      const content = readContent(room, body.content);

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
            proposalId: input.proposalId ?? null,
            approvedByUserId: input.approvedByUserId ?? null,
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
      if (options[room.kind] === null) return;

      await door(serviceFor(room), room, "revoke", "unavailable", { method: "POST" });
    },

    async restore(room: RoomRef): Promise<void> {
      if (options[room.kind] === null) return;

      await door(serviceFor(room), room, "restore", "unavailable", { method: "POST" });
    },

    async presence(room: RoomRef): Promise<{ boards: number }> {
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
