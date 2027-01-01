import type { CanvasExportInput, PdfDocumentInput, WorkspaceRecord } from "@v2/capabilities";
import type { CanvasContent, DocProjection } from "@v2/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SessionActor } from "@/src/server/identity/types";

type ExportCall =
  | { surface: "document"; input: PdfDocumentInput }
  | { surface: "canvas"; input: CanvasExportInput };

type RouteState = {
  session: SessionActor | null;
  planId: "free" | "pro" | "team";
  ownerType: "person" | "organization";
  workspace: WorkspaceRecord | null;
  docSnapshot: unknown;
  canvasSnapshot: unknown;
  failSnapshot: boolean;
  stream: ReadableStream<Uint8Array> | null;
  calls: ExportCall[];
};

const state = vi.hoisted<RouteState>(() => ({
  session: null,
  planId: "pro",
  ownerType: "person",
  workspace: null,
  docSnapshot: null,
  canvasSnapshot: null,
  failSnapshot: false,
  stream: null,
  calls: [],
}));

vi.mock("@/src/server/identity/actor", () => ({
  requireActor: () => Promise.resolve(state.session),
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => ({
    workspaces: {
      findById: (id: string) =>
        Promise.resolve(state.workspace?.id === id ? state.workspace : null),
    },
    rooms: {
      snapshot: (room: { kind: string }) =>
        state.failSnapshot
          ? Promise.reject(new Error("down"))
          : Promise.resolve({
              content: room.kind === "doc" ? state.docSnapshot : state.canvasSnapshot,
            }),
    },
    billing: {
      context: () =>
        Promise.resolve({
          organization: {
            id: state.ownerType === "person" ? "user-1" : "org-1",
            name: "Demo",
            personal: state.ownerType === "person",
          },
          owner: {
            ownerType: state.ownerType,
            ownerId: state.ownerType === "person" ? "user-1" : "org-1",
          },
          role: null,
          activeMembers: 1,
          memberId: "member-1",
        }),
      records: () =>
        Promise.resolve({
          entitlement: {
            planId: state.planId,
            seats: 1,
            periodStart: "2026-12-01T00:00:00.000Z",
            periodEnd: "2099-01-01T00:00:00.000Z",
          },
          credits: { used: 0, reserved: 0 },
          subscription: null,
          paymentFailure: null,
          invoices: [],
        }),
    },
    exporter: {
      document: (input: PdfDocumentInput) => {
        state.calls.push({ surface: "document", input });
        return state.stream ?? streamOf([1, 2, 3]);
      },
      canvas: (input: CanvasExportInput) => {
        state.calls.push({ surface: "canvas", input });
        return Promise.resolve(state.stream ?? streamOf([4, 5, 6]));
      },
    },
    media: {},
    mediaRows: {},
  }),
}));

vi.mock("@/src/server/identity/organization-gateway", () => ({
  organizationGateway: () => ({}),
}));

vi.mock("@/src/server/identity/people-gateway", () => ({
  peopleGateway: () => ({}),
}));

vi.mock("@/src/server/realtime/publisher", () => ({
  changesPublisher: () => () => undefined,
}));

const { GET } = await import("./route");

function streamOf(bytes: number[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(bytes));
      controller.close();
    },
  });
}

function delayedStream(): { stream: ReadableStream<Uint8Array>; release: () => void } {
  let releaseSecond = () => undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.from([1]));
      releaseSecond = () => {
        controller.enqueue(Uint8Array.from([2]));
        controller.close();
      };
    },
  });

  return { stream, release: () => releaseSecond() };
}

function actorIn(organizationId: string): SessionActor {
  return {
    actor: { type: "user", userId: "user-1", organizationId, memberId: "member-1" },
    person: { name: "Ada", email: "ada@example.com", emailVerified: true },
    organization: { id: organizationId, name: "Demo", personal: organizationId === "user-1" },
    role: "owner",
  };
}

const docProjection: DocProjection = {
  blocks: [],
  document: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "Secret document text" }],
    },
  ],
};

const canvasContent: CanvasContent = {
  shapes: [
    {
      id: "shape:s0",
      typeName: "shape",
      type: "geo",
      x: 10,
      y: 20,
      rotation: 0,
      index: "a1",
      parentId: "page:page",
      isLocked: false,
      opacity: 1,
      meta: {},
      props: { w: 100, h: 50, geo: "rectangle", richText: { content: [] } },
    },
  ],
  bindings: [],
};

function exportUrl(surface = "document", workspaceId = "ws-1"): string {
  return `http://app.test/api/workspaces/${workspaceId}/export/${surface}`;
}

beforeEach(() => {
  state.session = actorIn("org-1");
  state.planId = "pro";
  state.ownerType = "person";
  state.workspace = {
    id: "ws-1",
    name: "Launch plan: Q1/Q2",
    organizationId: "org-1",
    docRoomId: "doc-1",
    canvasRoomId: "canvas-1",
    archived: false,
  };
  state.docSnapshot = docProjection;
  state.canvasSnapshot = canvasContent;
  state.failSnapshot = false;
  state.stream = null;
  state.calls = [];
});

describe("the surface export route", () => {
  it("answers 401 when signed out", async () => {
    state.session = null;

    const response = await GET(new Request(exportUrl()));

    expect(response.status).toBe(401);
    expect(state.calls).toEqual([]);
  });

  it("answers the free-plan refusal with its upgrade path and renders nothing", async () => {
    state.planId = "free";

    const response = await GET(new Request(exportUrl()));

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain("Upgrade to Pro");
    expect(state.calls).toEqual([]);
  });

  it("streams the document PDF as a download named after the workspace", async () => {
    const response = await GET(new Request(exportUrl()));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="launch-plan-q1-q2-document.pdf"',
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.from([1, 2, 3]));
    expect(state.calls.map((call) => call.surface)).toEqual(["document"]);
    expect(state.calls[0]?.input).toMatchObject({
      title: "Launch plan: Q1/Q2",
      archived: false,
      document: docProjection,
    });
  });

  it("streams the canvas SVG separately from the document", async () => {
    const response = await GET(new Request(exportUrl("canvas")));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="launch-plan-q1-q2-canvas.svg"',
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(Uint8Array.from([4, 5, 6]));
    expect(state.calls.map((call) => call.surface)).toEqual(["canvas"]);
    expect(state.calls[0]?.input).toMatchObject({
      title: "Launch plan: Q1/Q2",
      archived: false,
      canvas: canvasContent,
    });
  });

  it("passes the archived state to the renderer", async () => {
    if (state.workspace === null) throw new Error("expected a workspace");
    state.workspace = { ...state.workspace, archived: true };

    const response = await GET(new Request(exportUrl("canvas")));

    expect(response.status).toBe(200);
    expect(state.calls[0]?.input).toMatchObject({ archived: true });
  });

  it("answers an unknown surface as not found without rendering", async () => {
    const response = await GET(new Request(exportUrl("board")));

    expect(response.status).toBe(404);
    expect(state.calls).toEqual([]);
  });

  it("answers an unreadable snapshot as unavailable", async () => {
    state.docSnapshot = { blocks: "not-blocks" };

    const response = await GET(new Request(exportUrl()));

    expect(response.status).toBe(503);
    expect(state.calls).toEqual([]);
  });

  it("answers a room failure as unavailable", async () => {
    state.failSnapshot = true;

    const response = await GET(new Request(exportUrl("canvas")));

    expect(response.status).toBe(503);
    expect(state.calls).toEqual([]);
  });

  it("sends the first chunk before the PDF stream finishes", async () => {
    const delayed = delayedStream();
    state.stream = delayed.stream;

    const response = await GET(new Request(exportUrl()));
    const body = response.body;
    if (body === null) throw new Error("expected a streaming body");
    const reader = body.getReader();
    const first = await reader.read();

    expect(first.done).toBe(false);
    expect(first.value).toEqual(Uint8Array.from([1]));
    delayed.release();
    const second = await reader.read();
    expect(second.value).toEqual(Uint8Array.from([2]));
    expect((await reader.read()).done).toBe(true);
  });
});
