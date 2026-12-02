import { actorReference as canvasActorReference } from "../actor";
import { isCanvasProjection, planCanvasBatch } from "../canvas-content";
import type { CanvasProjection } from "../canvas-content";
import type { JsonValue } from "../json";
import { RoomOwnerError } from "../room-owner";
import type {
  ApplyInput,
  ApplyResult,
  ContentOp,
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
  content: JsonValue;
  revision: string;
  revoked: boolean;
  applied: Map<string, ApplyResult>;
};

const roomKey = (room: RoomRef): string => `${room.kind}:${room.id}`;

function nextRevision(revision: string): string {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? `${revision}+1` : `rev-${Number(match[1]) + 1}`;
}

function projectionOf(content: JsonValue): CanvasProjection {
  return isCanvasProjection(content) ? structuredClone(content) : { nodes: [], edges: [] };
}

function projectOps(
  content: CanvasProjection,
  ops: readonly ContentOp[],
  writtenBy: string,
): CanvasProjection {
  const draft = structuredClone(content);

  for (const step of planCanvasBatch(draft, ops)) {
    if (step.kind === "add-node") {
      draft.nodes.push({
        id: step.node.id,
        kind: step.node.kind,
        x: step.node.x,
        y: step.node.y,
        text: step.node.text,
        updatedBy: writtenBy,
      });
      continue;
    }
    if (step.kind === "replace-node") {
      const index = draft.nodes.findIndex((node) => node.id === step.nodeId);
      if (index === -1) {
        throw new RoomOwnerError("invalid-ops", `Node ${step.nodeId} does not exist`);
      }
      draft.nodes[index] = {
        id: step.node.id,
        kind: step.node.kind,
        x: step.node.x,
        y: step.node.y,
        text: step.node.text,
        updatedBy: writtenBy,
      };
      continue;
    }
    if (step.kind === "add-edge") {
      draft.edges.push({
        id: step.edge.id,
        from: step.edge.from,
        to: step.edge.to,
        updatedBy: writtenBy,
      });
      continue;
    }
    const index = draft.edges.findIndex((edge) => edge.id === step.edgeId);
    if (index === -1) {
      throw new RoomOwnerError("invalid-ops", `Edge ${step.edgeId} does not exist`);
    }
    draft.edges[index] = {
      id: step.edge.id,
      from: step.edge.from,
      to: step.edge.to,
      updatedBy: writtenBy,
    };
  }

  return draft;
}

function settled<Value>(run: () => Value): Promise<Value> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

export function createInMemoryCanvasRoomOwner(
  options: { rooms?: readonly SeedCanvasRoom[] } = {},
): RoomOwnerPort {
  const rooms = new Map<string, StoredRoom>();

  for (const seed of options.rooms ?? []) {
    rooms.set(roomKey(seed.room), {
      room: seed.room,
      content: structuredClone(seed.content),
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
          content: structuredClone(stored.content),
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

        const nextContent = projectOps(
          projectionOf(stored.content),
          input.ops,
          canvasActorReference(input.actor),
        );
        const revision = nextRevision(stored.revision);

        stored.content = nextContent;
        stored.revision = revision;

        const result: ApplyResult = { revision, applied: input.ops.length };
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
