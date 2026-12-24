import type { DocAppType, CanvasAppType } from "@v2/collab/app-type";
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
import { createClient } from "@v2/http/client";

import type { FetchLike, RoomService } from "./service";

export type RoomClient = RoomOwnerPort &
  Required<Pick<RoomOwnerPort, "presence" | "ack" | "restore">>;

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

type CollabClient = {
  health: { $get: (args?: unknown) => Promise<Response> };
  snapshot: { ":roomId": { $get: (args: { param: { roomId: string } }) => Promise<Response> } };
  apply: {
    ":roomId": {
      $post: (args: { param: { roomId: string }; json?: unknown }) => Promise<Response>;
    };
  };
  save: { ":roomId": { $post: (args: { param: { roomId: string } }) => Promise<Response> } };
  revoke: { ":roomId": { $post: (args: { param: { roomId: string } }) => Promise<Response> } };
  restore: { ":roomId": { $post: (args: { param: { roomId: string } }) => Promise<Response> } };
  presence: { ":roomId": { $get: (args: { param: { roomId: string } }) => Promise<Response> } };
  ack: {
    ":roomId": {
      $post: (args: { param: { roomId: string }; json?: unknown }) => Promise<Response>;
    };
  };
};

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

  const docUnknown: unknown =
    options.doc === null
      ? null
      : createClient<DocAppType>(options.doc.httpUrl, {
          bearer: options.doc.secret,
          fetch: fetchImpl,
        });
  const docClient = docUnknown === null ? null : (docUnknown as CollabClient);

  const canvasUnknown: unknown =
    options.canvas === null
      ? null
      : createClient<CanvasAppType>(options.canvas.httpUrl, {
          bearer: options.canvas.secret,
          fetch: fetchImpl,
        });
  const canvasClient = canvasUnknown === null ? null : (canvasUnknown as CollabClient);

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

  function clientFor(room: RoomRef): { client: CollabClient; name: string } {
    if (room.kind === "doc") {
      if (docClient === null) {
        throw new RoomOwnerError("not-found", "The document service is not configured.");
      }
      return { client: docClient, name: SERVICE_NAMES.doc };
    }

    if (canvasClient === null) {
      throw new RoomOwnerError("not-found", "The canvas service is not configured.");
    }
    return { client: canvasClient, name: SERVICE_NAMES.canvas };
  }

  return {
    async snapshot(room: RoomRef): Promise<Snapshot> {
      const { client, name } = clientFor(room);
      serviceFor(room);
      const response = await client.snapshot[":roomId"].$get({
        param: { roomId: room.id },
      });

      if (!response.ok) throw await errorFrom(response, "not-found", name);

      const body = (await response.json()) as { revision?: unknown; content?: unknown };

      const revision = readNumber(body.revision);
      if (revision === null) throw new Error("The room service returned no revision.");

      const content = readContent(room, body.content);

      return { room, revision: revisionString(revision), content };
    },

    async apply(input: ApplyInput): Promise<ApplyResult> {
      const { client, name } = clientFor(input.room);
      serviceFor(input.room);
      const response = await client.apply[":roomId"].$post({
        param: { roomId: input.room.id },
        json: {
          actor: input.actor,
          idempotencyKey: input.idempotencyKey,
          ops: input.ops,
          mode: input.mode ?? "auto",
          proposalId: input.proposalId ?? null,
          approvedByUserId: input.approvedByUserId ?? null,
        },
      });

      if (!response.ok) throw await errorFrom(response, "unavailable", name);

      const body = (await response.json()) as ApplyBody;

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
      const { client, name } = clientFor(room);
      serviceFor(room);
      const response = await client.save[":roomId"].$post({
        param: { roomId: room.id },
      });

      if (!response.ok) throw await errorFrom(response, "unavailable", name);

      const body = (await response.json()) as { revision?: unknown };

      const revision = readNumber(body.revision);
      if (revision === null) throw new Error("The room service returned no revision.");

      return { revision: revisionString(revision) };
    },

    async revoke(room: RoomRef): Promise<void> {
      if (options[room.kind] === null) return;

      const { client, name } = clientFor(room);
      const response = await client.revoke[":roomId"].$post({
        param: { roomId: room.id },
      });

      if (!response.ok) throw await errorFrom(response, "unavailable", name);
    },

    async restore(room: RoomRef): Promise<void> {
      if (options[room.kind] === null) return;

      const { client, name } = clientFor(room);
      const response = await client.restore[":roomId"].$post({
        param: { roomId: room.id },
      });

      if (!response.ok) throw await errorFrom(response, "unavailable", name);
    },

    async presence(room: RoomRef): Promise<{ boards: number }> {
      if (room.kind === "doc") return { boards: 0 };

      const { client, name } = clientFor(room);
      serviceFor(room);
      const response = await client.presence[":roomId"].$get({
        param: { roomId: room.id },
      });

      if (!response.ok) throw await errorFrom(response, "not-found", name);

      const body = (await response.json()) as { boards?: unknown };

      return { boards: readNumber(body.boards) ?? 0 };
    },

    async ack(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult> {
      const { client, name } = clientFor(room);
      const response = await client.ack[":roomId"].$post({
        param: { roomId: room.id },
        json: input,
      });

      if (!response.ok) throw await errorFrom(response, "conflict", name);

      const body = (await response.json()) as { applied?: unknown; revision?: unknown };

      return { applied: body.applied === true, revision: readNumber(body.revision) ?? 0 };
    },
  };
}
