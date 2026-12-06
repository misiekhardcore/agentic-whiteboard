import { CanvasIntentError, RoomOwnerError } from "@v2/contracts";
import type { CanvasContent, CanvasShape } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { buildCanvasAction } from "./canvas-record";

const meta = { actionId: "call-1", writtenBy: "agent:run-1" };

function shape(id: string, x = 0, y = 0, w = 100, h = 100): CanvasShape {
  return {
    id: `shape:${id}`,
    typeName: "shape",
    type: "geo",
    x,
    y,
    rotation: 0,
    index: "a1",
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props: { w, h },
  };
}

const empty: CanvasContent = { shapes: [], bindings: [] };

function refusal(run: () => unknown): { code: string; name: string } {
  try {
    run();
  } catch (error) {
    if (error instanceof RoomOwnerError || error instanceof CanvasIntentError) {
      return { code: error.code, name: error.name };
    }
    throw error;
  }
  throw new Error("Expected the action to be refused");
}

describe("building a create action", () => {
  it("fills every prop and attributes the write on the record", () => {
    const action = buildCanvasAction(
      empty,
      {
        kind: "create",
        shapes: [
          {
            type: "geo",
            id: "card-1",
            x: 40,
            y: 80,
            geo: "rectangle",
            text: "Hello",
            note: "The release card",
          },
        ],
      },
      meta,
    );

    const [record] = action.shapes;
    expect(record).toMatchObject({
      id: "shape:card-1",
      typeName: "shape",
      type: "geo",
      x: 40,
      y: 80,
      parentId: "page:page",
      meta: { canvasWrittenBy: "agent:run-1", agentAction: "call-1", note: "The release card" },
    });
    expect(record?.props).toMatchObject({ geo: "rectangle", w: 100, h: 100 });
    expect(record?.props.richText).toMatchObject({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Hello" }] }],
    });
  });

  it("accepts an id that already carries tldraw's shape prefix", () => {
    const action = buildCanvasAction(
      empty,
      { kind: "create", shapes: [{ type: "geo", id: "shape:card-1" }] },
      meta,
    );

    // The tool schema lets a model name the record the way tldraw does; the
    // prefix must not be doubled, and it must not be rejected either.
    expect(action.shapes[0]).toMatchObject({ id: "shape:card-1" });
  });

  it("mints a deterministic id when the model names none", () => {
    const action = buildCanvasAction(
      empty,
      {
        kind: "create",
        shapes: [
          { type: "note", text: "One" },
          { type: "note", text: "Two" },
        ],
      },
      meta,
    );

    expect(action.shapes.map((record) => record.id)).toEqual(["shape:call-1-0", "shape:call-1-1"]);
  });

  it("refuses an id the intent names twice", () => {
    expect(
      refusal(() =>
        buildCanvasAction(
          empty,
          {
            kind: "create",
            shapes: [
              { type: "note", id: "same" },
              { type: "note", id: "same" },
            ],
          },
          meta,
        ),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });

  it("refuses an id already on the board", () => {
    expect(
      refusal(() =>
        buildCanvasAction(
          { shapes: [shape("card-1")], bindings: [] },
          { kind: "create", shapes: [{ type: "note", id: "card-1" }] },
          meta,
        ),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });

  it("refuses an arrow that names no shape to connect", () => {
    // A floating arrow is a line with a head: tldraw draws its default
    // 0→200 body wherever the intent put it, and nothing follows the blocks it
    // was meant to join. The refusal tells the model to name the ends.
    expect(
      refusal(() =>
        buildCanvasAction(
          { shapes: [shape("card-1"), shape("card-2", 300)], bindings: [] },
          { kind: "create", shapes: [{ type: "arrow", id: "arrow-1", x: 120, y: 80 }] },
          meta,
        ),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });

  it("refuses an arrow that names only one end", () => {
    // The other end keeps tldraw's default 0→200 body, so half a binding draws
    // the same floating stroke the model was told not to make.
    expect(
      refusal(() =>
        buildCanvasAction(
          { shapes: [shape("card-1")], bindings: [] },
          { kind: "create", shapes: [{ type: "arrow", id: "arrow-1", fromId: "card-1" }] },
          meta,
        ),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });

  it("refuses an arrow that names itself as an end", () => {
    // The arrow exists by the time the ends are read, so an unguarded id check
    // would write a binding whose two ends are the same record: one the content
    // validator rejects, leaving an arrow that reads as unbound.
    expect(
      refusal(() =>
        buildCanvasAction(
          { shapes: [shape("card-1")], bindings: [] },
          {
            kind: "create",
            shapes: [{ type: "arrow", id: "arrow-1", fromId: "arrow-1", toId: "card-1" }],
          },
          meta,
        ),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });

  it("binds an arrow's named ends when it is created", () => {
    const action = buildCanvasAction(
      { shapes: [shape("card-1"), shape("card-2", 300)], bindings: [] },
      {
        kind: "create",
        shapes: [{ type: "arrow", id: "arrow-1", fromId: "card-1", toId: "card-2" }],
      },
      meta,
    );

    expect(action.bindings).toMatchObject([
      {
        id: "binding:arrow-1-start",
        fromId: "shape:arrow-1",
        toId: "shape:card-1",
        props: { terminal: "start" },
      },
      {
        id: "binding:arrow-1-end",
        fromId: "shape:arrow-1",
        toId: "shape:card-2",
        props: { terminal: "end" },
      },
    ]);
  });
});

describe("building an update action", () => {
  it("changes the named fields and attributes the write", () => {
    const action = buildCanvasAction(
      { shapes: [shape("card-1", 0, 0)], bindings: [] },
      { kind: "update", shapes: [{ id: "shape:card-1", x: 42, props: { w: 240 } }] },
      meta,
    );

    expect(action.shapes[0]).toMatchObject({
      id: "shape:card-1",
      x: 42,
      y: 0,
      meta: { canvasWrittenBy: "agent:run-1", agentAction: "call-1" },
      props: { w: 240, h: 100 },
    });
  });

  it("refuses an id that is not on the board", () => {
    expect(
      refusal(() =>
        buildCanvasAction(empty, { kind: "update", shapes: [{ id: "shape:missing", x: 1 }] }, meta),
      ),
    ).toEqual({ code: "invalid-input", name: "RoomOwnerError" });
  });
});

describe("building a delete action", () => {
  it("removes the bindings that name the deleted shape first", () => {
    const content: CanvasContent = {
      shapes: [shape("card-1"), shape("arrow-1")],
      bindings: [
        {
          id: "binding:arrow-1-end",
          typeName: "binding",
          type: "arrow",
          fromId: "shape:arrow-1",
          toId: "shape:card-1",
          meta: {},
          props: { terminal: "end" },
        },
      ],
    };

    const action = buildCanvasAction(content, { kind: "delete", ids: ["shape:card-1"] }, meta);

    expect(action.remove).toEqual(["binding:arrow-1-end", "shape:card-1"]);
  });
});

describe("building the layout verbs", () => {
  it("labels each named shape with rich text", () => {
    const action = buildCanvasAction(
      { shapes: [shape("card-1")], bindings: [] },
      { kind: "label", ids: ["shape:card-1"], text: "Ship it" },
      meta,
    );

    expect(action.shapes[0]?.props.richText).toMatchObject({
      content: [{ type: "paragraph", content: [{ type: "text", text: "Ship it" }] }],
    });
  });

  it("aligns named shapes on the set's left edge", () => {
    const action = buildCanvasAction(
      { shapes: [shape("a", 0), shape("b", 200)], bindings: [] },
      { kind: "align", ids: ["shape:a", "shape:b"], edge: "left" },
      meta,
    );

    expect(action.shapes.map((record) => ({ id: record.id, x: record.x }))).toEqual([
      { id: "shape:a", x: 0 },
      { id: "shape:b", x: 0 },
    ]);
  });

  it("refuses a verb it does not know", () => {
    expect(refusal(() => buildCanvasAction(empty, { kind: "resize" } as never, meta))).toEqual({
      code: "invalid-input",
      name: "RoomOwnerError",
    });
  });
});
