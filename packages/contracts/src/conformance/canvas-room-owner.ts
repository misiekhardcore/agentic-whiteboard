import { describe, expect, it } from "vitest";

import type { Actor } from "../actor";
import { createCanvasArrowBinding, isCanvasContent } from "../canvas-content";
import type { CanvasContent } from "../canvas-content";
import type { JsonValue } from "../json";
import { RoomOwnerError } from "../room-owner";
import type { ContentOp, RoomOwnerErrorCode, RoomOwnerPort, RoomRef } from "../room-owner";

export type CanvasRoomOwnerFixture = {
  owner: RoomOwnerPort;
  room: RoomRef;
  actor: Actor;
  seedContent: JsonValue;
  /** A batch that creates one shape and updates a seeded one. */
  applyOps: readonly ContentOp[];
  /** The shape ids that batch must leave in the room, in store order. */
  appliedShapeIds: readonly string[];
  /**
   * A batch that creates an arrow and binds its end to the seeded shape, so
   * the arrow attaches to the board instead of floating over it.
   */
  bindOps: readonly ContentOp[];
  /** The binding ids that batch must leave in the room. */
  appliedBindingIds: readonly string[];
  /**
   * A batch that deletes the shape an arrow end is bound to and spends that
   * end on a shape the same batch creates, so the end is released by the
   * cascade delete rather than staying taken until a second apply.
   */
  rebindOps: readonly ContentOp[];
  /** A batch that names the same shape twice. */
  repeatedShapeOps: readonly ContentOp[];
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

function contentOf(content: JsonValue): CanvasContent {
  if (!isCanvasContent(content)) throw new Error("The fixture must return canvas content");
  return content;
}

function shapeIdsOf(content: JsonValue): string[] {
  return contentOf(content).shapes.map((shape) => shape.id);
}

function bindingIdsOf(content: JsonValue): string[] {
  return contentOf(content).bindings.map((binding) => binding.id);
}

export function describeCanvasRoomOwnerContract(
  name: string,
  createFixture: () => CanvasRoomOwnerFixture,
): void {
  describe(name, () => {
    it("returns the stored content and its revision", async () => {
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
      expect(shapeIdsOf(after.content)).toEqual(fixture.appliedShapeIds);
      expect(after.revision).toBe(result.revision);
    });

    it("binds an arrow to a shape so the arrow attaches to it", async () => {
      const fixture = createFixture();

      const applied = await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-bind",
        ops: fixture.bindOps,
      });

      expect(applied.applied).toBe(fixture.bindOps.length);

      const after = await fixture.owner.snapshot(fixture.room);
      expect(bindingIdsOf(after.content)).toEqual(fixture.appliedBindingIds);

      const binding = contentOf(after.content).bindings[0];
      expect(binding).toMatchObject({
        typeName: "binding",
        type: "arrow",
        fromId: "shape:arrow-1",
        toId: "shape:card-1",
        props: {
          terminal: "end",
          normalizedAnchor: { x: 0.5, y: 0.5 },
          isExact: false,
          isPrecise: false,
          snap: "none",
        },
      });
    });

    it("rebinds an arrow end in the batch that deletes the shape it was on", async () => {
      const fixture = createFixture();

      await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-bind",
        ops: fixture.bindOps,
      });

      await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-rebind",
        ops: fixture.rebindOps,
      });

      const after = await fixture.owner.snapshot(fixture.room);
      expect(shapeIdsOf(after.content)).toEqual(["shape:arrow-1", "shape:card-2"]);
      expect(bindingIdsOf(after.content)).toEqual(["binding:arrow-1-end"]);
      expect(contentOf(after.content).bindings[0]).toMatchObject({
        id: "binding:arrow-1-end",
        fromId: "shape:arrow-1",
        toId: "shape:card-2",
      });
    });

    it("removes the bindings of a shape it deletes", async () => {
      const fixture = createFixture();

      await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-bind",
        ops: fixture.bindOps,
      });

      await fixture.owner.apply({
        room: fixture.room,
        actor: fixture.actor,
        idempotencyKey: "op-delete-target",
        ops: [{ kind: "delete-shapes", payload: { shapeIds: ["shape:card-1"] } }],
      });

      const after = await fixture.owner.snapshot(fixture.room);
      expect(bindingIdsOf(after.content)).toEqual([]);
    });

    it("refuses a binding whose arrow is not on the board", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);

      await expectRefusal(
        fixture.owner.apply({
          room: fixture.room,
          actor: fixture.actor,
          idempotencyKey: "op-bind-missing",
          ops: [
            {
              kind: "create-bindings",
              payload: {
                bindings: [createCanvasArrowBinding({ fromId: "arrow-missing", toId: "card-1" })],
              },
            },
          ],
        }),
        "invalid-ops",
      );

      await expect(fixture.owner.snapshot(fixture.room)).resolves.toMatchObject({
        content: before.content,
        revision: before.revision,
      });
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

      const after = await fixture.owner.snapshot(fixture.room);
      expect(shapeIdsOf(after.content)).toEqual(fixture.appliedShapeIds);
      expect(after.revision).toBe(first.revision);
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

    it("applies nothing when a batch names one shape twice", async () => {
      const fixture = createFixture();
      const before = await fixture.owner.snapshot(fixture.room);

      await expectRefusal(
        fixture.owner.apply({
          room: fixture.room,
          actor: fixture.actor,
          idempotencyKey: "op-double-write",
          ops: fixture.repeatedShapeOps,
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
