import { describe, expect, it } from "vitest";

import type { Actor } from "../actor";
import { isCanvasProjection } from "../canvas-content";
import type { JsonValue } from "../json";
import { RoomOwnerError } from "../room-owner";
import type { ContentOp, RoomOwnerErrorCode, RoomOwnerPort, RoomRef } from "../room-owner";

export type CanvasRoomOwnerFixture = {
  owner: RoomOwnerPort;
  room: RoomRef;
  actor: Actor;
  seedContent: JsonValue;
  applyOps: readonly ContentOp[];
  appliedContent: JsonValue;
  invalidOps: readonly ContentOp[];
};

async function expectRefusal(promise: Promise<unknown>, code: RoomOwnerErrorCode): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(RoomOwnerError);
    expect((error as RoomOwnerError).code).toBe(code);
    return;
  }
  throw new Error(`Expected the room owner to refuse with ${code}`);
}

export function describeCanvasRoomOwnerContract(
  name: string,
  createFixture: () => CanvasRoomOwnerFixture,
): void {
  describe(name, () => {
    it("returns the stored projection and its revision", async () => {
      const fixture = createFixture();
      const snapshot = await fixture.owner.snapshot(fixture.room);

      expect(snapshot.room).toEqual(fixture.room);
      expect(snapshot.content).toEqual(fixture.seedContent);
      expect(snapshot.revision.length).toBeGreaterThan(0);
    });

    it("applies a batch and advances the revision", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);

      const result = await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-1",
        ops: fixture.applyOps,
      });

      expect(result.applied).toBe(fixture.applyOps.length);
      expect(result.revision).not.toBe(before.revision);

      const after = await fixture.owner.snapshot(fixture.room);
      expect(after.content).toEqual(fixture.appliedContent);
      expect(after.revision).toBe(result.revision);
    });

    it("records the actor that wrote the shape", async () => {
      const fixture = createFixture();

      await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-attribution",
        ops: fixture.applyOps,
      });

      const after = await fixture.owner.snapshot(fixture.room);
      expect(JSON.stringify(after.content)).toContain(
        fixture.actor.type === "user"
          ? `user:${fixture.actor.userId}`
          : `agent:${fixture.actor.runId}`,
      );
    });

    it("applies a replayed key zero times", async () => {
      const fixture = createFixture();
      const input = {
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-1",
        ops: fixture.applyOps,
      };

      const first = await fixture.owner.apply(input);
      const replay = await fixture.owner.apply(input);

      expect(replay.applied).toBe(0);
      expect(replay.revision).toBe(first.revision);
      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: fixture.appliedContent,
        revision: first.revision,
      });
    });

    it("saves the current revision without changing the content", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);

      const saved = await fixture.owner.save(fixture.room);

      expect(saved.revision).toBe(before.revision);
      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: before.content,
        revision: before.revision,
      });
    });

    it("saves the revision an apply produced when it saves next", async () => {
      const fixture = createFixture();
      const applied = await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-save",
        ops: fixture.applyOps,
      });

      await expect(fixture.owner.save(fixture.room)).resolves.toEqual({
        revision: applied.revision,
      });
    });

    it("applies nothing when a batch writes one node twice", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);
      if (!isCanvasProjection(fixture.seedContent)) {
        throw new Error("The fixture must seed a canvas projection");
      }

      const nodeId = fixture.seedContent.nodes[0]?.id;
      if (nodeId === undefined) throw new Error("The fixture must seed a node");

      const replace = (x: number): ContentOp => ({
        kind: "replace-node",
        payload: {
          nodeId,
          node: { id: nodeId, kind: "shape", x, y: 0, text: null },
        },
      });

      await expectRefusal(
        fixture.owner.apply({
          room: fixture.room,
          actor: fixture.actor,
          idempotencyKey: "op-double-replace",
          ops: [replace(1), replace(2)],
        }),
        "invalid-ops",
      );

      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: before.content,
        revision: before.revision,
      });
    });

    it("applies nothing when a batch contains an invalid operation", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);

      await expectRefusal(
        fixture.owner.apply({
          room: fixture.room,
          actor: fixture.actor,
          idempotencyKey: "op-invalid",
          ops: fixture.invalidOps,
        }),
        "invalid-ops",
      );

      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: before.content,
        revision: before.revision,
      });
    });

    it("refuses writes after revoke but keeps the content readable", async () => {
      const fixture = createFixture();
      await fixture.owner.revoke(fixture.room);

      await expectRefusal(
        fixture.owner.apply({
          room: fixture.room,
          actor: fixture.actor,
          idempotencyKey: "op-after-revoke",
          ops: fixture.applyOps,
        }),
        "room-revoked",
      );

      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: fixture.seedContent,
      });
    });

    it("reports a room it does not hold", async () => {
      const fixture = createFixture();
      const missing: RoomRef = { ...fixture.room, id: `${fixture.room.id}-missing` };

      await expectRefusal(fixture.owner.snapshot(missing), "room-not-found");
      await expectRefusal(
        fixture.owner.apply({
          room: missing,
          actor: fixture.actor,
          idempotencyKey: "op-missing",
          ops: fixture.applyOps,
        }),
        "room-not-found",
      );
    });
  });
}
