import type { DatabaseSync } from "node:sqlite";

import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from "@tldraw/sync-core";
import { createBindingId, createShapeId, createTLSchema, PageRecordType } from "@tldraw/tlschema";
import type { TLUnknownBinding, TLUnknownShape } from "@tldraw/tlschema";
import {
  actorReference,
  canvasBindingName,
  canvasShapeName,
  isCanvasBinding,
  isJsonValue,
  revisionString,
  RoomOwnerError,
  sortCanvasBindings,
  sortCanvasShapes,
} from "@v2/contracts";
import type {
  AckResult,
  ApplyInput,
  ApplyResult,
  CanvasAction,
  CanvasBinding,
  CanvasContent,
  CanvasShape,
  CanvasVerbPayload,
  JsonValue,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";
import type { CanvasRoomState, CanvasRoomStateStore } from "@v2/db/canvas-room-state";

import { buildCanvasAction } from "./canvas-record";

export type CanvasRoom = {
  room: TLSocketRoom;
  owner: TldrawCanvasRoom;
  db: DatabaseSync;
  close(): void;
};

export type TldrawCanvasRoomOptions = {
  room: TLSocketRoom;
  state: CanvasRoomStateStore;
  roomId: string;
  organizationId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonObjectOf(value: unknown): Record<string, JsonValue> {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, JsonValue] => isJsonValue(entry[1])),
  );
}

function settled<Value>(run: () => Value): Promise<Value> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function pageId(parentId: string) {
  return PageRecordType.createId(
    parentId.startsWith("page:") ? parentId.slice("page:".length) : parentId,
  );
}

function toRecord(shape: CanvasShape): TLUnknownShape {
  return {
    ...shape,
    index: shape.index as TLUnknownShape["index"],
    id: createShapeId(canvasShapeName(shape.id)),
    parentId: pageId(shape.parentId),
  } satisfies TLUnknownShape;
}

function toBindingRecord(binding: CanvasBinding): TLUnknownBinding {
  return {
    ...binding,
    id: createBindingId(canvasBindingName(binding.id)),
    fromId: createShapeId(canvasShapeName(binding.fromId)),
    toId: createShapeId(canvasShapeName(binding.toId)),
  } satisfies TLUnknownBinding;
}

function fromRecord(record: unknown): CanvasShape | null {
  if (!isRecord(record) || record.typeName !== "shape") return null;
  if (
    typeof record.id !== "string" ||
    typeof record.type !== "string" ||
    typeof record.x !== "number" ||
    typeof record.y !== "number"
  ) {
    return null;
  }

  return {
    id: record.id,
    typeName: "shape",
    type: record.type,
    x: record.x,
    y: record.y,
    rotation: typeof record.rotation === "number" ? record.rotation : 0,
    index: typeof record.index === "string" ? record.index : "a1",
    parentId: typeof record.parentId === "string" ? record.parentId : "page:page",
    isLocked: record.isLocked === true,
    opacity: typeof record.opacity === "number" ? record.opacity : 1,
    meta: jsonObjectOf(record.meta),
    props: jsonObjectOf(record.props),
  };
}

export class TldrawCanvasRoom implements RoomOwnerPort {
  readonly reference: RoomRef;
  private readonly room: TLSocketRoom;
  private readonly state: CanvasRoomStateStore;

  constructor(options: TldrawCanvasRoomOptions) {
    this.room = options.room;
    this.state = options.state;
    this.reference = { kind: "canvas", id: options.roomId, organizationId: options.organizationId };
  }

  private held(room: RoomRef): CanvasRoomState {
    if (room.kind !== this.reference.kind || room.id !== this.reference.id) {
      throw new RoomOwnerError(
        "not-found",
        `This owner holds ${this.reference.kind}:${this.reference.id}, not ${room.kind}:${room.id}.`,
      );
    }

    return this.state.read();
  }

  shapes(): CanvasShape[] {
    const shapes: CanvasShape[] = [];
    for (const entry of this.room.getCurrentSnapshot().documents) {
      const shape = fromRecord(entry.state);
      if (shape !== null) shapes.push(shape);
    }
    return sortCanvasShapes(shapes);
  }

  bindings(): CanvasBinding[] {
    const bindings: CanvasBinding[] = [];
    for (const entry of this.room.getCurrentSnapshot().documents) {
      if (isCanvasBinding(entry.state)) bindings.push(entry.state);
    }
    return sortCanvasBindings(bindings);
  }

  content(): CanvasContent {
    return { shapes: this.shapes(), bindings: this.bindings() };
  }

  snapshot(room: RoomRef): Promise<Snapshot> {
    return settled(() => ({
      room: this.reference,
      revision: revisionString(this.held(room).revision),
      content: this.content(),
    }));
  }

  private async write(action: CanvasAction): Promise<void> {
    try {
      await this.room.updateStore((canvasStore) => {
        for (const id of action.remove) canvasStore.delete(id);
        for (const shape of action.shapes) canvasStore.put(toRecord(shape));
        for (const binding of action.bindings) canvasStore.put(toBindingRecord(binding));
      });
    } catch (error) {
      if (error instanceof RoomOwnerError) throw error;
      throw new RoomOwnerError(
        "invalid-input",
        error instanceof Error ? error.message : "That action does not fit the canvas.",
      );
    }
  }

  async apply(input: ApplyInput): Promise<ApplyResult> {
    const state = this.held(input.room);

    if (state.revoked) {
      throw new RoomOwnerError("read-only", "This canvas room was revoked.");
    }

    if ((state.applied[input.idempotencyKey] ?? 0) > 0) {
      return { revision: revisionString(state.revision), applied: 0, mode: "server" };
    }

    const op = input.ops[0];
    if (op === undefined) {
      return { revision: revisionString(state.revision), applied: 0, mode: "server" };
    }

    const payload = isRecord(op.payload)
      ? ({ ...op.payload, kind: op.kind } as CanvasVerbPayload)
      : null;
    if (payload === null) {
      throw new RoomOwnerError("invalid-input", "That canvas action has no payload.");
    }

    const action = buildCanvasAction(this.content(), payload, {
      actionId: input.idempotencyKey,
      writtenBy: actorReference(input.actor),
    });

    if ((input.mode ?? "server") === "client") {
      this.state.apply({ actionId: input.idempotencyKey, mode: "client" });
      return {
        revision: revisionString(state.revision),
        applied: 0,
        mode: "client",
        action,
        expectedRevision: state.revision,
      };
    }

    await this.write(action);
    const saved = this.state.apply({ actionId: input.idempotencyKey, mode: "server" });

    return {
      revision: revisionString(saved.revision),
      applied: action.shapes.length + action.bindings.length + action.remove.length,
      mode: "server",
    };
  }

  ack(room: RoomRef, input: { actionId: string; revision: number }): Promise<AckResult> {
    return settled(() => {
      this.held(room);
      const acked = this.state.ack(input);
      if (acked === null) {
        throw new RoomOwnerError("conflict", "That action is not waiting for this board.");
      }

      return { applied: true, revision: acked.revision };
    });
  }

  save(room: RoomRef): Promise<SaveResult> {
    return settled(() => ({ revision: revisionString(this.held(room).revision) }));
  }

  revoke(room: RoomRef): Promise<void> {
    return settled(() => {
      this.held(room);
      this.state.revoke(true);
    });
  }

  restore(room: RoomRef): Promise<void> {
    return settled(() => {
      this.held(room);
      this.state.revoke(false);
    });
  }

  close(): void {
    this.room.close();
  }
}

export function createCanvasRoom({
  db,
  state,
  roomId,
  organizationId,
}: {
  db: DatabaseSync;
  state: CanvasRoomStateStore;
  roomId: string;
  organizationId: string;
}): CanvasRoom {
  const storage = new SQLiteSyncStorage({ sql: new NodeSqliteWrapper(db) });
  const room = new TLSocketRoom({ storage, schema: createTLSchema() });
  const owner = new TldrawCanvasRoom({ room, state, roomId, organizationId });

  return {
    room,
    owner,
    db,
    close() {
      room.close();
      db.close();
    },
  };
}
