import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { RoomOwnerError } from "@v2/contracts";
import type {
  ApplyInput,
  ApplyResult,
  RoomOwnerPort,
  RoomRef,
  SaveResult,
  Snapshot,
} from "@v2/contracts";
import type { CanvasRoomOwnerFixture } from "@v2/contracts/conformance";
import { describeCanvasRoomOwnerContract } from "@v2/contracts/conformance";

import { createCanvasRoom } from "./canvas-owner";
import { canvasFixture } from "./test-support/canvas-fixture";

const accountId = "account-1";
const actor = { type: "user" as const, userId: "user-1", accountId };

const directories: string[] = [];

function createFixture(): CanvasRoomOwnerFixture {
  const directory = mkdtempSync(join(tmpdir(), "canvas-owner-"));
  directories.push(directory);

  const fixture = canvasFixture();
  const db = new DatabaseSync(join(directory, "room.db"));
  const room = createCanvasRoom({
    db,
    roomId: "room-1",
    accountId,
    initialContent: fixture.seedContent,
  });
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
    seedContent: fixture.seedContent,
    applyOps: fixture.applyOps,
    appliedShapeIds: fixture.appliedShapeIds,
    bindOps: fixture.bindOps,
    appliedBindingIds: fixture.appliedBindingIds,
    rebindOps: fixture.rebindOps,
    repeatedShapeOps: fixture.repeatedShapeOps,
    invalidOps: fixture.invalidOps,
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
