import type { DatabaseSync } from "node:sqlite";

import { NodeSqliteWrapper, SQLiteSyncStorage, TLSocketRoom } from "@tldraw/sync-core";
import { createBindingId, createShapeId, createTLSchema } from "@tldraw/tlschema";
import type { TLBinding, TLShape } from "@tldraw/tlschema";
import {
  actorReference,
  canvasBindingName,
  canvasShapeName,
  isCanvasBinding,
  revisionString,
  RoomOwnerError,
  sortCanvasBindings,
  sortCanvasShapes,
} from "@v2/contracts";
import type {
  AckResult,
  ApplyInput,
  ApplyResult,
  CanvasBinding,
  CanvasContent,
  CanvasShape,
  CanvasVerbPayload,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";
import { readCanvasRoomState, updateCanvasRoomState } from "@v2/db/canvas-room-state";

import { buildCanvasAction } from "./canvas-record";

export type CanvasRoom = {
  /** The tldraw room shared with the live socket. */
  room: TLSocketRoom;
  /** The canvas owner for that room. */
  owner: TldrawCanvasRoom;
  /** The database file behind the room. */
  db: DatabaseSync;
  /** Releases the lease and closes the database file. */
  close(): void;
};

export type TldrawCanvasRoomOptions = {
  room: TLSocketRoom;
  db: DatabaseSync;
  roomId: string;
  accountId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The tldraw record a shape becomes: the store validates it before commit. */
function toRecord(shape: CanvasShape): TLShape {
  return {
    ...shape,
    id: createShapeId(canvasShapeName(shape.id)),
  } as unknown as TLShape;
}

/** The tldraw record a binding becomes. */
function toBindingRecord(binding: CanvasBinding): TLBinding {
  return {
    ...binding,
    id: createBindingId(canvasBindingName(binding.id)),
  } as unknown as TLBinding;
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
    meta: isRecord(record.meta) ? (record.meta as CanvasShape["meta"]) : {},
    props: isRecord(record.props) ? (record.props as CanvasShape["props"]) : {},
  };
}

type CanvasStore = {
  put(record: unknown): void;
  delete(id: string): void;
};

/**
 * The canvas room owner's write half: content is tldraw's own store, and
 * bookkeeping lives in the room file. One verb is one `updateStore`
 * transaction, so a board receives the diff or nothing.
 */
export class TldrawCanvasRoom {
  readonly reference: RoomRef;
  private readonly room: TLSocketRoom;
  private readonly db: DatabaseSync;
  private readonly roomId: string;

  constructor(options: TldrawCanvasRoomOptions) {
    this.room = options.room;
    this.db = options.db;
    this.roomId = options.roomId;
    this.reference = { kind: "canvas", id: options.roomId, accountId: options.accountId };
  }

  /** The board as it is in the store: every shape on the room's page. */
  shapes(): CanvasShape[] {
    const shapes: CanvasShape[] = [];
    for (const entry of this.room.getCurrentSnapshot().documents) {
      const shape = fromRecord(entry.state);
      if (shape !== null) shapes.push(shape);
    }
    return sortCanvasShapes(shapes);
  }

  /** The bindings in the store: the arrow ends attached to their shapes. */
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

  private revision(): number {
    return readCanvasRoomState(this.db, this.roomId).revision;
  }

  snapshot(): Promise<Snapshot> {
    return Promise.resolve({
      room: this.reference,
      revision: revisionString(this.revision()),
      content: this.content(),
    });
  }

  async apply(input: ApplyInput): Promise<ApplyResult> {
    const state = readCanvasRoomState(this.db, this.roomId);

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

    // The op names the verb and carries the rest of the payload; the builder
    // reads one body, so the two halves are joined before it runs.
    const payload =
      isRecord(op.payload) && op.payload !== null
        ? ({ ...op.payload, kind: op.kind } as CanvasVerbPayload)
        : null;
    if (payload === null) {
      throw new RoomOwnerError("invalid-input", "That canvas action has no payload.");
    }

    const writtenBy = actorReference(input.actor);
    const action = buildCanvasAction(this.content(), payload, {
      actionId: input.idempotencyKey,
      writtenBy,
    });

    if ((input.mode ?? "server") === "client") {
      updateCanvasRoomState(this.db, this.roomId, (current) => ({
        ...current,
        applied: { ...current.applied, [input.idempotencyKey]: 0 },
      }));
      return {
        revision: revisionString(state.revision),
        applied: 0,
        mode: "client",
        action,
        expectedRevision: state.revision,
      };
    }

    try {
      await this.room.updateStore((store) => {
        const canvasStore = store as unknown as CanvasStore;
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

    const saved = updateCanvasRoomState(this.db, this.roomId, (current) => {
      const revision = current.revision + 1;
      return {
        ...current,
        revision,
        applied: { ...current.applied, [input.idempotencyKey]: revision },
      };
    });

    return {
      revision: revisionString(saved.revision),
      applied: action.shapes.length + action.bindings.length + action.remove.length,
      mode: "server",
    };
  }

  /** Confirms the open board applied the records it was handed. */
  ack(actionId: string, revision: number): AckResult {
    const saved = updateCanvasRoomState(this.db, this.roomId, (state) => {
      if (state.applied[actionId] !== 0 || revision !== state.revision + 1) {
        throw new RoomOwnerError("conflict", "That action is not waiting for this board.");
      }

      const next = state.revision + 1;
      return { ...state, revision: next, applied: { ...state.applied, [actionId]: next } };
    });

    return { applied: true, revision: saved.revision };
  }

  save(): Promise<SaveResult> {
    return Promise.resolve({ revision: revisionString(this.revision()) });
  }

  revoke(): Promise<void> {
    updateCanvasRoomState(this.db, this.roomId, (state) => ({ ...state, revoked: true }));
    return Promise.resolve();
  }

  close(): void {
    this.room.close();
  }
}

export function createCanvasRoom({
  db,
  roomId,
  accountId,
}: {
  db: DatabaseSync;
  roomId: string;
  accountId: string;
}): CanvasRoom {
  const storage = new SQLiteSyncStorage({ sql: new NodeSqliteWrapper(db) });
  const room = new TLSocketRoom({ storage, schema: createTLSchema() });
  const owner = new TldrawCanvasRoom({ room, db, roomId, accountId });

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
