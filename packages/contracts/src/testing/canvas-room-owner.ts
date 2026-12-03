import { actorReference as canvasActorReference } from "../actor";
import {
  applyCanvasPlan,
  canvasBindings,
  isCanvasContent,
  planCanvasBatch,
  sortCanvasBindings,
  sortCanvasShapes,
} from "../canvas-content";
import type { CanvasContent } from "../canvas-content";
import type { JsonValue } from "../json";
import { RoomOwnerError } from "../room-owner";
import type {
  ApplyInput,
  ApplyResult,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "../room-owner";

export type SeedCanvasRoom = {
  room: RoomRef;
  content: JsonValue;
  revision?: string;
};

type StoredRoom = {
  room: RoomRef;
  content: CanvasContent;
  revision: string;
  revoked: boolean;
  applied: Map<string, ApplyResult>;
};

const roomKey = (room: RoomRef): string => `${room.kind}:${room.id}`;

function nextRevision(revision: string): string {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? `${revision}+1` : `rev-${Number(match[1]) + 1}`;
}

function contentOf(content: JsonValue): CanvasContent {
  return isCanvasContent(content)
    ? {
        shapes: sortCanvasShapes(structuredClone(content.shapes)),
        bindings: sortCanvasBindings(structuredClone(canvasBindings(content))),
      }
    : { shapes: [], bindings: [] };
}

function settled<Value>(run: () => Value): Promise<Value> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/**
 * The in-memory canvas owner. It plans and applies the same batch the tldraw
 * owner does, through the same shared plan, so the conformance suite pins the
 * behaviour of both implementations with one fixture.
 */
export function createInMemoryCanvasRoomOwner(
  options: { rooms?: readonly SeedCanvasRoom[] } = {},
): RoomOwnerPort {
  const rooms = new Map<string, StoredRoom>();

  for (const seed of options.rooms ?? []) {
    rooms.set(roomKey(seed.room), {
      room: seed.room,
      content: contentOf(seed.content),
      revision: seed.revision ?? "rev-1",
      revoked: false,
      applied: new Map(),
    });
  }

  function requireRoom(room: RoomRef): StoredRoom {
    const stored = rooms.get(roomKey(room));
    if (stored === undefined) {
      throw new RoomOwnerError("room-not-found", `No room ${roomKey(room)} is held`);
    }
    return stored;
  }

  return {
    snapshot(room: RoomRef): Promise<Snapshot> {
      return settled(() => {
        const stored = requireRoom(room);
        return {
          room: stored.room,
          revision: stored.revision,
          content: {
            shapes: sortCanvasShapes(structuredClone(stored.content.shapes)),
            bindings: sortCanvasBindings(structuredClone(canvasBindings(stored.content))),
          },
        };
      });
    },

    apply(input: ApplyInput): Promise<ApplyResult> {
      return settled(() => {
        const stored = requireRoom(input.room);

        if (stored.revoked) {
          throw new RoomOwnerError("room-revoked", `Room ${roomKey(input.room)} was revoked`);
        }

        const replay = stored.applied.get(input.idempotencyKey);
        if (replay !== undefined) {
          return { revision: replay.revision, applied: 0 };
        }

        if (input.ops.length === 0) {
          return { revision: stored.revision, applied: 0 };
        }

        const writtenBy = canvasActorReference(input.actor);
        const steps = planCanvasBatch(stored.content, input.ops, writtenBy);
        const revision = nextRevision(stored.revision);

        stored.content = applyCanvasPlan(stored.content, steps, writtenBy);
        stored.revision = revision;

        const result: ApplyResult = { revision, applied: steps.length };
        stored.applied.set(input.idempotencyKey, result);
        return result;
      });
    },

    save(room: RoomRef): Promise<SaveResult> {
      return settled(() => ({ revision: requireRoom(room).revision }));
    },

    revoke(room: RoomRef): Promise<void> {
      return settled(() => {
        requireRoom(room).revoked = true;
      });
    },
  };
}
