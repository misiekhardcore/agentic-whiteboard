import type { Actor, CanvasBinding, CanvasContent, CanvasShape } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { canvasRead, invoke } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces, unusedThreads } from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  accountId: "account-1",
  docRoomId: "doc-1",
  archived: false,
};

function shape(index: number): CanvasShape {
  return {
    id: `shape:s${index}`,
    typeName: "shape",
    type: "geo",
    x: index,
    y: 0,
    rotation: 0,
    index: `a${String(index).padStart(4, "0")}`,
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props: { w: 100, h: 100, geo: "rectangle" },
  };
}

function context(content: CanvasContent): CapabilityContext {
  return {
    actor: person,
    workspaces: {
      ...unusedWorkspaces,
      findById: (id) => Promise.resolve(id === workspace.id ? workspace : null),
    },
    rooms: createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "canvas", id: workspace.id, accountId: workspace.accountId },
          content,
        },
      ],
    }),
    organizations: unusedOrganizations,
    billing: unusedBilling,
    threads: unusedThreads,
  };
}

function arrowShape(): { shape: CanvasShape; bindings: CanvasBinding[] } {
  return {
    shape: {
      ...shape(2),
      id: "shape:arrow-1",
      type: "arrow",
      props: { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    },
    bindings: [
      {
        id: "binding:arrow-1-start",
        typeName: "binding",
        type: "arrow",
        fromId: "shape:arrow-1",
        toId: "shape:s0",
        meta: {},
        props: { terminal: "start" },
      },
    ],
  };
}

describe("canvas.read", () => {
  it("tells the model in one line what the canvas holds", async () => {
    const link = arrowShape();

    const result = await invoke(
      canvasRead,
      context({
        shapes: [shape(0), { ...shape(1), type: "note" }, link.shape],
        bindings: link.bindings,
      }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: true, summary: "3 shapes: 1 arrow, 1 geo, 1 note." });
  });

  it("says an empty canvas is empty", async () => {
    const result = await invoke(canvasRead, context({ shapes: [], bindings: [] }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, summary: "The canvas is empty." });
  });

  it("says when the canvas holds more shapes than the page it returned", async () => {
    const shapes = Array.from({ length: 250 }, (_, index) => shape(index));

    const result = await invoke(canvasRead, context({ shapes, bindings: [] }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, total: 250, truncated: true });
    if (!result.ok) throw new Error("expected the canvas to be read");
    expect(result.shapes).toHaveLength(200);
  });

  it("reports the geo the board really drew", async () => {
    const ellipse = { ...shape(0), props: { w: 100, h: 100, geo: "ellipse" } };

    const result = await invoke(canvasRead, context({ shapes: [ellipse], bindings: [] }), {
      workspaceId: "ws-1",
    });

    if (!result.ok) throw new Error("expected the canvas to be read");
    expect(result.shapes[0]).toMatchObject({ type: "geo", geo: "ellipse" });
  });

  it("names no geo the write verbs cannot draw", async () => {
    const hexagon = { ...shape(0), props: { w: 100, h: 100, geo: "hexagon" } };

    const result = await invoke(canvasRead, context({ shapes: [hexagon], bindings: [] }), {
      workspaceId: "ws-1",
    });

    if (!result.ok) throw new Error("expected the canvas to be read");
    expect(result.shapes[0]).toMatchObject({ type: "geo", id: "s0" });
    expect(result.shapes[0]).not.toHaveProperty("geo");
  });

  it("says a canvas it returned whole is whole", async () => {
    const result = await invoke(canvasRead, context({ shapes: [shape(0)], bindings: [] }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, total: 1, truncated: false });
  });
});
