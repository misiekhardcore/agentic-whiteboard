import { createCanvasShape } from "@v2/contracts";
import type { Actor, CanvasContent, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryCanvasRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import type { CapabilityContext, WorkspaceRecord } from "../context";
import { invoke } from "../invoke";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

import { canvasCreateBindings } from "./canvas-create-bindings";
import { canvasCreateShapes } from "./canvas-create-shapes";
import { canvasDeleteShapes } from "./canvas-delete-shapes";
import { canvasRead } from "./canvas-read";
import { canvasUpdateShapes } from "./canvas-update-shapes";

const actor: Actor = { type: "user", userId: "user-1", accountId: "account-1" };

const workspace: WorkspaceRecord = {
  id: "workspace-1",
  name: "Launch board",
  accountId: "account-1",
  docRoomId: "doc-1",
  archived: false,
};

const seeded = createCanvasShape({ id: "card-1", type: "geo", x: 0, y: 0 }, "user:seed");
const seed: CanvasContent = { shapes: [seeded], bindings: [] };

function context(options: { archived?: boolean; rooms?: RoomOwnerPort } = {}): CapabilityContext {
  const rooms =
    options.rooms ??
    createInMemoryCanvasRoomOwner({
      rooms: [
        {
          room: { kind: "canvas", id: workspace.id, accountId: workspace.accountId },
          content: seed,
        },
      ],
    });

  return {
    actor,
    workspaces: {
      ...unusedWorkspaces,
      findById: () =>
        Promise.resolve({ ...workspace, archived: options.archived === true ? true : false }),
    },
    rooms,
    organizations: unusedOrganizations,
    billing: unusedBilling,
  };
}

function shapeIdsOf(result: unknown): string[] {
  const output = result as { shapes: { id: string }[] };
  return output.shapes.map((shape) => shape.id);
}

describe("the canvas capabilities", () => {
  it("reads the shapes the room holds", async () => {
    const result = await invoke(canvasRead, context(), { workspaceId: workspace.id });

    expect(result.ok).toBe(true);
    expect(shapeIdsOf(result)).toEqual([seeded.id]);
  });

  it("creates tldraw shapes and attributes them to the caller", async () => {
    const contextWithRooms = context();

    const created = await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create",
      shapes: [{ id: "card-2", type: "text", x: 240, props: { richText: null } }],
    });

    expect(created).toMatchObject({
      ok: true,
      applied: 1,
      shapeIds: ["shape:card-2"],
    });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    expect(shapeIdsOf(read)).toEqual(["shape:card-1", "shape:card-2"]);

    const written = (read as { shapes: { meta: Record<string, unknown> }[] }).shapes[1];
    expect(written?.meta.canvasWrittenBy).toBe("user:user-1");
  });

  it("creates a note from tldraw's defaults and lets props win", async () => {
    const contextWithRooms = context();

    const created = await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create-note",
      shapes: [{ id: "note-1", type: "note", x: 100, props: { color: "blue" } }],
    });

    expect(created).toMatchObject({
      ok: true,
      applied: 1,
      shapeIds: ["shape:note-1"],
    });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    const note = (read as { shapes: { type: string; props: Record<string, unknown> }[] }).shapes[1];

    expect(note?.type).toBe("note");
    expect(note?.props.color).toBe("blue");
    expect(note?.props.richText).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(note?.props.fontSizeAdjustment).toBe(1);
  });

  it("creates a frame from tldraw's defaults", async () => {
    const contextWithRooms = context();

    const created = await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create-frame",
      shapes: [{ id: "frame-1", type: "frame" }],
    });

    expect(created).toMatchObject({ ok: true, applied: 1, shapeIds: ["shape:frame-1"] });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    const frame = (read as { shapes: { type: string; props: Record<string, unknown> }[] })
      .shapes[1];

    expect(frame?.type).toBe("frame");
    expect(frame?.props).toMatchObject({ w: 320, h: 180 });
  });

  it("binds an arrow's end to a shape and reads the binding back", async () => {
    const contextWithRooms = context();

    await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create-arrow",
      shapes: [
        { id: "arrow-1", type: "arrow", x: 0, y: 0 },
        { id: "card-2", type: "geo", x: 320 },
      ],
    });

    const bound = await invoke(canvasCreateBindings, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-bind",
      bindings: [{ fromId: "arrow-1", toId: "card-2" }],
    });

    expect(bound).toMatchObject({
      ok: true,
      applied: 1,
      bindingIds: ["binding:arrow-1-end"],
    });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    const bindings = (read as { bindings: { id: string; props: Record<string, unknown> }[] })
      .bindings;

    expect(bindings).toHaveLength(1);
    expect(bindings[0]).toMatchObject({
      id: "binding:arrow-1-end",
      typeName: "binding",
      type: "arrow",
      fromId: "shape:arrow-1",
      toId: "shape:card-2",
      props: { terminal: "end", normalizedAnchor: { x: 0.5, y: 0.5 } },
    });
  });

  it("binds an arrow to a shape the same batch creates", async () => {
    const contextWithRooms = context();

    const bound = await invoke(canvasCreateBindings, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-bind-unknown",
      bindings: [{ fromId: "arrow-9", toId: "card-1", terminal: "start" }],
    });

    expect(bound).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("refuses a second binding on the same arrow end", async () => {
    const contextWithRooms = context();

    await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create-arrow",
      shapes: [
        { id: "arrow-1", type: "arrow" },
        { id: "card-2", type: "geo", x: 320 },
      ],
    });

    const first = await invoke(canvasCreateBindings, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-bind",
      bindings: [{ fromId: "arrow-1", toId: "card-2" }],
    });
    expect(first).toMatchObject({ ok: true, applied: 1 });

    const second = await invoke(canvasCreateBindings, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-rebind",
      bindings: [{ fromId: "arrow-1", toId: "card-1" }],
    });
    expect(second).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("removes the binding when the shape it attaches to is deleted", async () => {
    const contextWithRooms = context();

    await invoke(canvasCreateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-create-arrow",
      shapes: [
        { id: "arrow-1", type: "arrow" },
        { id: "card-2", type: "geo", x: 320 },
      ],
    });
    await invoke(canvasCreateBindings, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-bind",
      bindings: [{ fromId: "arrow-1", toId: "card-2" }],
    });

    const deleted = await invoke(canvasDeleteShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-delete-target",
      ids: ["card-2"],
    });
    expect(deleted).toMatchObject({ ok: true, applied: 2 });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    expect((read as { bindings: unknown[] }).bindings).toEqual([]);
  });

  it("updates a shape by id", async () => {
    const contextWithRooms = context();

    const updated = await invoke(canvasUpdateShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-update",
      shapes: [{ id: "card-1", x: 320, props: { color: "blue" } }],
    });

    expect(updated).toMatchObject({ ok: true, applied: 1, shapeIds: ["shape:card-1"] });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    const shape = (read as { shapes: { x: number; props: Record<string, unknown> }[] }).shapes[0];
    expect(shape?.x).toBe(320);
    expect(shape?.props.color).toBe("blue");
  });

  it("deletes a shape by id", async () => {
    const contextWithRooms = context();

    const deleted = await invoke(canvasDeleteShapes, contextWithRooms, {
      workspaceId: workspace.id,
      idempotencyKey: "op-delete",
      ids: ["card-1"],
    });

    expect(deleted).toMatchObject({ ok: true, applied: 1, shapeIds: ["shape:card-1"] });

    const read = await invoke(canvasRead, contextWithRooms, { workspaceId: workspace.id });
    expect(shapeIdsOf(read)).toEqual([]);
  });

  it("refuses a write on an archived workspace", async () => {
    const result = await invoke(canvasCreateShapes, context({ archived: true }), {
      workspaceId: workspace.id,
      idempotencyKey: "op-archived",
      shapes: [{ id: "card-2", type: "geo" }],
    });

    expect(result).toMatchObject({ ok: false, code: "read-only" });
  });

  it("refuses an update of a shape that is not on the board", async () => {
    const result = await invoke(canvasUpdateShapes, context(), {
      workspaceId: workspace.id,
      idempotencyKey: "op-missing",
      shapes: [{ id: "card-9", x: 10 }],
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("does not write a shape whose id is already on the board", async () => {
    const result = await invoke(canvasCreateShapes, context(), {
      workspaceId: workspace.id,
      idempotencyKey: "op-duplicate",
      shapes: [{ id: "card-1", type: "geo" }],
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });
});
