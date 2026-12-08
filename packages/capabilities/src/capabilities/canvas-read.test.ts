import type { Actor, CanvasContent, CanvasShape } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { canvasRead, invoke } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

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
  };
}

describe("canvas.read", () => {
  it("says when the canvas holds more shapes than the page it returned", async () => {
    const shapes = Array.from({ length: 250 }, (_, index) => shape(index));

    const result = await invoke(canvasRead, context({ shapes, bindings: [] }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, total: 250, truncated: true });
    if (!result.ok) throw new Error("expected the canvas to be read");
    expect(result.shapes).toHaveLength(200);
  });

  it("says a canvas it returned whole is whole", async () => {
    const result = await invoke(canvasRead, context({ shapes: [shape(0)], bindings: [] }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, total: 1, truncated: false });
  });
});
