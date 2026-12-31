import type { ToolDefinition } from "@langchain/core/language_models/base";
import type { WorkspaceReader } from "@v2/capabilities";
import type { CanvasBinding, CanvasShape, JsonValue } from "@v2/contracts";
import { createRoomClient } from "@v2/room-client";
import type { FetchLike } from "@v2/room-client";
import { describe, expect, it } from "vitest";

import { createToolCatalog } from "./tools";
import type { AgentRunContext, PrepareOutcome, PreparedCall, ToolResult } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "workspace:ws-run:user:user-1",
  messageId: "message-1",
  workspaceId: "ws-run",
  organizationId: "org-1",
  memberId: "member-1",
  userId: "user-1",
};

type CanvasState = {
  down: boolean;
  revision: number;
  shapes: CanvasShape[];
  bindings: CanvasBinding[];
};

type RoomCall = { url: string; init?: RequestInit };

function geoShape(id: string, x: number, text: string): CanvasShape {
  return {
    id: `shape:${id}`,
    typeName: "shape",
    type: "geo",
    x,
    y: 0,
    rotation: 0,
    index: "a1",
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props: {
      w: 100,
      h: 100,
      geo: "rectangle",
      richText: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      },
    },
  };
}

function arrowShape(
  id: string,
  fromId: string,
  toId: string,
): {
  shape: CanvasShape;
  bindings: CanvasBinding[];
} {
  return {
    shape: {
      id: `shape:${id}`,
      typeName: "shape",
      type: "arrow",
      x: 0,
      y: 0,
      rotation: 0,
      index: "a1",
      parentId: "page:page",
      isLocked: false,
      opacity: 1,
      meta: {},
      props: { start: { x: 100, y: 50 }, end: { x: 300, y: 50 } },
    },
    bindings: [
      {
        id: `binding:${id}-start`,
        typeName: "binding",
        type: "arrow",
        fromId: `shape:${id}`,
        toId: `shape:${fromId}`,
        meta: {},
        props: { terminal: "start" },
      },
      {
        id: `binding:${id}-end`,
        typeName: "binding",
        type: "arrow",
        fromId: `shape:${id}`,
        toId: `shape:${toId}`,
        meta: {},
        props: { terminal: "end" },
      },
    ],
  };
}

function shapeOfFocused(focused: Record<string, unknown>): CanvasShape {
  const id = typeof focused.id === "string" ? focused.id : "minted";
  const text = typeof focused.text === "string" ? focused.text : "";
  const props: Record<string, JsonValue> = {
    richText: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    },
  };

  return {
    id: id.startsWith("shape:") ? id : `shape:${id}`,
    typeName: "shape",
    type: typeof focused.type === "string" ? focused.type : "note",
    x: typeof focused.x === "number" ? focused.x : 0,
    y: typeof focused.y === "number" ? focused.y : 0,
    rotation: 0,
    index: "a1",
    parentId: "page:page",
    isLocked: false,
    opacity: 1,
    meta: {},
    props,
  };
}

function canvasService(state: CanvasState) {
  const calls: RoomCall[] = [];

  function urlOf(input: string | URL | Request): string {
    if (typeof input === "string") return input;
    if (input instanceof URL) return input.toString();
    return input.url;
  }

  const fetchImpl: FetchLike = (input, init) => {
    const url = urlOf(input);
    calls.push({ url, init });

    if (state.down) return Promise.resolve(Response.json({ code: "unavailable" }, { status: 503 }));

    if (url.includes("/snapshot/")) {
      return Promise.resolve(
        Response.json({
          revision: state.revision,
          content: { shapes: state.shapes, bindings: state.bindings },
        }),
      );
    }

    if (url.includes("/apply/")) {
      const raw = typeof init?.body === "string" ? init.body : "{}";
      const body = JSON.parse(raw) as {
        ops: { kind: string; payload: { shapes?: Record<string, unknown>[] } }[];
      };
      const op = body.ops[0];

      if (op?.kind === "create") {
        for (const focused of op.payload.shapes ?? []) {
          state.shapes.push(shapeOfFocused(focused));
        }
      }

      state.revision += 1;
      return Promise.resolve(
        Response.json({ revision: state.revision, applied: 1, mode: "server" }),
      );
    }

    return Promise.resolve(Response.json({}, { status: 404 }));
  };

  return { fetchImpl, calls };
}

function workspaceReader(): WorkspaceReader {
  return {
    findById: (id) =>
      Promise.resolve(
        id === "ws-run"
          ? {
              id: "ws-run",
              name: "Demo workspace",
              organizationId: "org-1",
              docRoomId: "doc-1",
              archived: false,
              permission: "edit" as const,
            }
          : null,
      ),
    list: () => Promise.reject(new Error("The agent does not list organizations.")),
    countActive: () => Promise.resolve(0),
    createWithinLimit: () =>
      Promise.reject(new Error("The agent does not create workspaces here.")),
    restoreWithinLimit: () => Promise.reject(new Error("not expected")),
    remove: () => Promise.reject(new Error("not expected")),
    setArchived: () => Promise.reject(new Error("The agent does not archive in this test.")),
    move: () => Promise.reject(new Error("The agent does not move in this test.")),
    update: () => Promise.reject(new Error("The agent does not update in this test.")),
  };
}

function catalogFor(state: CanvasState) {
  const service = canvasService(state);
  const rooms = createRoomClient({
    doc: null,
    canvas: { httpUrl: "http://canvas.test", secret: "canvas-secret" },
    fetchImpl: service.fetchImpl,
  });

  return {
    ...service,
    catalog: createToolCatalog({ workspaces: workspaceReader(), rooms }),
  };
}

function preparedOf(value: PrepareOutcome): PreparedCall {
  if (value.kind !== "ready") throw new Error("expected the call to be prepared");
  return value.prepared;
}

function fieldsOf(definition: ToolDefinition | undefined): string[] {
  const parameters = definition?.function.parameters as {
    properties?: Record<string, unknown>;
  };

  return Object.keys(parameters.properties ?? {});
}

function outputOf(result: ToolResult): Record<string, unknown> {
  return result.output as Record<string, unknown>;
}

describe("the canvas tools the model sees", () => {
  it("offers a read and a create, each labelled, with no replay key in the schema", () => {
    const { catalog } = catalogFor({ down: false, revision: 1, shapes: [], bindings: [] });
    const definitions = catalog.definitions();
    const read = definitions.find((definition) => definition.function.name === "canvas_read");
    const create = definitions.find((definition) => definition.function.name === "canvas_create");

    expect(fieldsOf(read)).toEqual(["workspaceId"]);
    expect(fieldsOf(create)).toEqual(["workspaceId", "shapes"]);
    expect(read?.function.description).toEqual(expect.stringContaining("Read canvas"));
    expect(create?.function.description).toEqual(expect.stringContaining("Create shapes"));
  });

  it("reads the canvas in the run's workspace and answers its revision, summary and ids", async () => {
    const link = arrowShape("flow", "table", "queue");
    const { catalog, calls } = catalogFor({
      down: false,
      revision: 7,
      shapes: [geoShape("table", 0, "users"), geoShape("queue", 300, "jobs"), link.shape],
      bindings: link.bindings,
    });

    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "canvas_read", args: { workspaceId: "ws-run" } },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);
    const output = outputOf(result);

    expect(result.ok).toBe(true);
    expect(output).toMatchObject({
      ok: true,
      revision: "rev-7",
      summary: "3 shapes: 2 geo, 1 arrow.",
    });
    expect(output.shapes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "table", type: "geo", text: "users" }),
        expect.objectContaining({ id: "flow", type: "arrow", fromId: "table", toId: "queue" }),
      ]),
    );
    expect(calls.map((call) => call.url)).toEqual(["http://canvas.test/snapshot/ws-run"]);
  });

  it("creates the note the model asked for and reads it back under the id it returned", async () => {
    const { catalog } = catalogFor({ down: false, revision: 1, shapes: [], bindings: [] });

    const created = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "canvas_create",
          args: {
            workspaceId: "ws-run",
            shapes: [{ type: "note", id: "note-1", text: "we still owe the migration" }],
          },
        },
        run,
      ),
    );
    const createdResult = await catalog.execute(created, run);

    expect(createdResult.ok).toBe(true);
    expect(outputOf(createdResult)).toMatchObject({ ok: true, shapeIds: ["note-1"] });

    const read = preparedOf(
      await catalog.prepare(
        { id: "call-2", name: "canvas_read", args: { workspaceId: "ws-run" } },
        run,
      ),
    );
    const readResult = await catalog.execute(read, run);

    expect(outputOf(readResult).shapes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "note-1", type: "note", text: "we still owe the migration" }),
      ]),
    );
  });

  it("refuses a read with the kernel's shape and a hint when the canvas is down", async () => {
    const { catalog } = catalogFor({ down: true, revision: 1, shapes: [], bindings: [] });

    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "canvas_read", args: { workspaceId: "ws-run" } },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);

    expect(result.ok).toBe(false);
    expect(outputOf(result)).toMatchObject({
      ok: false,
      code: "unavailable",
      error: "The canvas is unavailable right now.",
    });
    expect(outputOf(result).hint).toEqual(expect.any(String));
  });

  it("refuses a create with the kernel's shape and a hint when the canvas is down", async () => {
    const { catalog } = catalogFor({ down: true, revision: 1, shapes: [], bindings: [] });

    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "canvas_create",
          args: { workspaceId: "ws-run", shapes: [{ type: "note", id: "note-1" }] },
        },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);

    expect(result.ok).toBe(false);
    expect(outputOf(result)).toMatchObject({ ok: false, code: "unavailable" });
    expect(outputOf(result).hint).toEqual(expect.any(String));
  });
});
