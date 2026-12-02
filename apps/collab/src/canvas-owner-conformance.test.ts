import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { RoomOwnerError } from "@v2/contracts";
import type {
  ApplyInput,
  ApplyResult,
  CanvasProjection,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";
import type { RoomOwnerFixture } from "@v2/contracts/conformance";
import { describeCanvasRoomOwnerContract } from "@v2/contracts/conformance";

import { createCanvasRoom } from "./canvas-owner";

const accountId = "account-1";
const actor = { type: "user" as const, userId: "user-1", accountId };

const seedContent: CanvasProjection = {
  nodes: [{ id: "node-1", kind: "shape", x: 0, y: 0, text: "Start", updatedBy: null }],
  edges: [],
};

const applyOps = [
  {
    kind: "add-node",
    payload: { node: { id: "node-2", kind: "text", x: 200, y: 0, text: "Next" } },
  },
  { kind: "add-edge", payload: { edge: { id: "edge-1", from: "node-1", to: "node-2" } } },
] as const;

const appliedContent: CanvasProjection = {
  nodes: [
    { id: "node-1", kind: "shape", x: 0, y: 0, text: "Start", updatedBy: null },
    { id: "node-2", kind: "text", x: 200, y: 0, text: "Next", updatedBy: "user:user-1" },
  ],
  edges: [{ id: "edge-1", from: "node-1", to: "node-2", updatedBy: "user:user-1" }],
};

const directories: string[] = [];

function createFixture(): RoomOwnerFixture {
  const directory = mkdtempSync(join(tmpdir(), "canvas-owner-"));
  directories.push(directory);

  const db = new DatabaseSync(join(directory, "room.db"));
  const room = createCanvasRoom({ db, roomId: "room-1", accountId, initialContent: seedContent });
  const reference: RoomRef = { kind: "canvas", id: "room-1", accountId };

  const owner: RoomOwnerPort = {
    async snapshot(target): Promise<Snapshot> {
      requireRoom(target, reference);
      return room.owner.snapshot();
    },
    async apply(input: ApplyInput): Promise<ApplyResult> {
      requireRoom(input.room, reference);
      return room.owner.apply(input);
    },
    async save(target): Promise<SaveResult> {
      requireRoom(target, reference);
      return room.owner.save();
    },
    async revoke(target): Promise<void> {
      requireRoom(target, reference);
      return room.owner.revoke();
    },
  };

  return {
    owner,
    room: reference,
    actor,
    seedContent,
    applyOps: [...applyOps],
    appliedContent,
    invalidOps: [{ kind: "add-node", payload: { node: { id: "bad id!" } } }],
  };
}

function requireRoom(target: RoomRef, room: RoomRef): void {
  if (target.id !== room.id || target.kind !== room.kind) {
    throw new RoomOwnerError("room-not-found", "That canvas room does not exist.");
  }
}

describeCanvasRoomOwnerContract("the tldraw canvas room owner", createFixture);

process.on("exit", () => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});
